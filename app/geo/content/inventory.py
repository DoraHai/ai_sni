"""Keep removed monitoring inventory out of new work while retaining its history."""
from sqlalchemy import or_, select

from app.models import GeoOptimizationBusiness as Business, GeoOptimizationUnit as Unit, GeoPrompt


def removed_businesses(tenant_id):
    return select(Business.id).where(Business.tenant_id == tenant_id, Business.status == "deleted")


def visible_prompt_inventory(tenant_id):
    removed_units = select(Unit.id).where(
        Unit.tenant_id == tenant_id,
        or_(Unit.status == "deleted", Unit.business_id.in_(removed_businesses(tenant_id))),
    )
    return or_(GeoPrompt.unit_id.is_(None), GeoPrompt.unit_id.not_in(removed_units))
