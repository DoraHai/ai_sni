"""Regression checks for tenant-scoped GEO prompt candidates."""

from __future__ import annotations

import os
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost/test")
os.environ.setdefault("BAIDU_APP_ID", "test")
os.environ.setdefault("BAIDU_SECRET_KEY", "test")
os.environ.setdefault("BAIDU_DEFAULT_USERNAME", "test")
os.environ.setdefault("BAIDU_DEFAULT_UCID", "0")
os.environ.setdefault("BAIDU_SELF_ACCESS_TOKEN", "test")
os.environ.setdefault("BAIDU_SELF_TOKEN_EXPIRES_AT", "2099-01-01T00:00:00Z")
os.environ.setdefault(
    "CRYPTO_MASTER_KEY_B64", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
)
os.environ.setdefault("ADMIN_API_KEY", "test-admin-key")

from app.geo.content import routes
from app.security.auth import AuthContext


class ListGeoPromptsTests(unittest.IsolatedAsyncioTestCase):
    async def test_active_inventory_only_requires_active_tenant_business_and_unit(self):
        session = SimpleNamespace(scalars=AsyncMock(return_value=[]))
        ctx = AuthContext(
            user_id=7,
            username="operator",
            role_name="ops",
            tenant_id=1,
            permissions={"geo.content": "view"},
        )

        result = await routes.list_prompts(
            tenant_id=1,
            status="active",
            active_inventory_only=True,
            tag=None,
            question_group=None,
            is_brand_probe=None,
            need_recheck=None,
            unit_id=None,
            business_id=None,
            ctx=ctx,
            session=session,
        )

        self.assertEqual(result, {"items": []})
        stmt = session.scalars.await_args.args[0]
        sql = str(stmt.compile(compile_kwargs={"literal_binds": True}))
        self.assertIn("JOIN geo_optimization_units", sql)
        self.assertIn("JOIN geo_optimization_businesses", sql)
        self.assertIn("geo_prompts.tenant_id = 1", sql)
        self.assertIn("geo_optimization_units.tenant_id = 1", sql)
        self.assertIn("geo_optimization_businesses.tenant_id = 1", sql)
        self.assertIn("geo_optimization_units.status = 'active'", sql)
        self.assertIn("geo_optimization_businesses.status = 'active'", sql)
        self.assertIn("geo_prompts.status = 'active'", sql)


def test_prompt_pause_resume_and_soft_delete(tmp_path, monkeypatch):
    import asyncio
    from test_advisor_scoped_writes import fixture_token, write_sandbox
    from datetime import datetime
    from app.models import GeoPrompt, GeoContentTask, GeoAnswerSnapshot

    async def run():
        async with write_sandbox(tmp_path, monkeypatch) as env:
            async with env.factory() as session:
                session.add(GeoAnswerSnapshot(id=101, tenant_id=10, prompt_id=10,
                                              raw_text='existing answer', captured_at=datetime(2026, 1, 1)))
                await session.commit()
            admin = fixture_token(uid=2, native=True)
            for status in ('archived', 'active', 'deleted'):
                response = await env.request('PATCH', '/prompts/10', body={'status': status}, auth=admin)
                assert response.status_code == 200, response.text
                for params, visible in [({}, status != 'deleted'), ({'status': 'active'}, status == 'active')]:
                    listing = await env.request('GET', '/prompts', params=params, auth=admin)
                    assert listing.status_code == 200, listing.text
                    assert (10 in {p['id'] for p in listing.json()['items']}) == visible
            async with env.factory() as session:
                assert (await session.get(GeoPrompt, 10)).status == 'deleted'
                assert (await session.get(GeoContentTask, 10)).prompt_id == 10
                answer = await session.get(GeoAnswerSnapshot, 101)
                assert answer.prompt_id == 10 and answer.raw_text == 'existing answer'
                assert (await session.get(GeoPrompt, 20)).status == 'active'

    asyncio.run(run())


def test_removed_business_and_keyword_hide_descendants_but_keep_history(tmp_path, monkeypatch):
    import asyncio
    from datetime import datetime

    from app.models import GeoAnswerSnapshot, GeoContentTask, GeoOptimizationUnit, GeoPrompt
    from test_advisor_scoped_writes import write_sandbox

    async def run():
        async with write_sandbox(tmp_path, monkeypatch) as env:
            async with env.factory() as session:
                session.add(GeoAnswerSnapshot(id=101, tenant_id=10, prompt_id=10,
                                              raw_text="existing answer", captured_at=datetime(2026, 1, 1)))
                await session.commit()

            async def patch(resource, status):
                response = await env.request("PATCH", resource + "/10", body={"status": status})
                assert response.status_code == 200, response.text
                assert response.json()["status"] == status

            async def listed(resource):
                response = await env.request("GET", resource, params={"status": ""})
                assert response.status_code == 200, response.text
                return 10 in {item["id"] for item in response.json()["items"]}

            await patch("/optimization-units", "archived")
            assert await listed("/optimization-units")
            await patch("/optimization-units", "deleted")
            assert not await listed("/optimization-units")
            assert not await listed("/prompts")
            assert await listed("/optimization-businesses")

            await patch("/optimization-units", "active")
            assert await listed("/prompts")
            await patch("/optimization-businesses", "deleted")
            for resource in ("/optimization-businesses", "/optimization-units", "/prompts"):
                assert not await listed(resource)
            async with env.factory() as session:
                assert (await session.get(GeoOptimizationUnit, 10)).status == "active"
                assert (await session.get(GeoPrompt, 10)).status == "active"
                assert (await session.get(GeoContentTask, 10)).prompt_id == 10
                assert (await session.get(GeoAnswerSnapshot, 101)).raw_text == "existing answer"

    asyncio.run(run())


if __name__ == "__main__":
    unittest.main()
