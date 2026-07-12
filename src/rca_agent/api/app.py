from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import FastAPI, Path, Request, status
from fastapi.responses import JSONResponse
from pydantic import model_validator

from rca_agent.adapters.memory import InMemoryInvestigationRepository
from rca_agent.adapters.scenarios import ScenarioRegistry, ScenarioSummary
from rca_agent.application.service import (
    InvestigationNotFound,
    InvestigationReportUnavailable,
    InvestigationService,
)
from rca_agent.domain.models import Alert, IncidentReport, Investigation, StrictModel

logger = logging.getLogger(__name__)


class CreateInvestigationRequest(StrictModel):
    scenario_id: str | None = None
    alert: Alert | None = None

    @model_validator(mode="after")
    def require_exactly_one_input(self) -> CreateInvestigationRequest:
        if (self.scenario_id is None) == (self.alert is None):
            raise ValueError("provide exactly one of scenario_id or alert")
        return self


def create_app() -> FastAPI:
    app = FastAPI(
        title="Evidence-Driven RCA Agent",
        version="0.1.0",
        description=(
            "Deterministic, auditable root-cause investigations from runtime and change evidence."
        ),
    )
    registry = ScenarioRegistry.default()
    service = InvestigationService(
        registry=registry,
        repository=InMemoryInvestigationRepository(),
        clock=lambda: datetime.now(UTC),
    )
    app.state.registry = registry
    app.state.investigation_service = service

    @app.exception_handler(InvestigationNotFound)
    async def investigation_not_found(
        request: Request,
        exc: InvestigationNotFound,
    ) -> JSONResponse:
        del request
        return _error_response(
            status.HTTP_404_NOT_FOUND,
            "investigation_not_found",
            str(exc),
            {"investigation_id": str(exc.investigation_id)},
        )

    @app.exception_handler(InvestigationReportUnavailable)
    async def report_unavailable(
        request: Request,
        exc: InvestigationReportUnavailable,
    ) -> JSONResponse:
        del request
        return _error_response(
            status.HTTP_409_CONFLICT,
            "investigation_report_unavailable",
            str(exc),
            {"investigation_id": str(exc.investigation_id)},
        )

    @app.exception_handler(KeyError)
    async def scenario_not_found(request: Request, exc: KeyError) -> JSONResponse:
        del request
        return _error_response(
            status.HTTP_404_NOT_FOUND,
            "scenario_not_found",
            str(exc).strip("'"),
        )

    @app.exception_handler(Exception)
    async def internal_error(request: Request, exc: Exception) -> JSONResponse:
        del request
        logger.error("unhandled API error", exc_info=exc)
        return _error_response(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            "internal_error",
            "an unexpected internal error occurred",
        )

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok", "service": "evidence-driven-rca-agent"}

    @app.get("/api/v1/scenarios", response_model=list[ScenarioSummary])
    async def list_scenarios() -> list[ScenarioSummary]:
        return registry.list()

    @app.post(
        "/api/v1/investigations",
        response_model=Investigation,
        status_code=status.HTTP_201_CREATED,
    )
    async def create_investigation(payload: CreateInvestigationRequest) -> Investigation:
        return await service.create(scenario_id=payload.scenario_id, alert=payload.alert)

    @app.get("/api/v1/investigations/{investigation_id}", response_model=Investigation)
    async def get_investigation(
        investigation_id: Annotated[UUID, Path()],
    ) -> Investigation:
        return await service.get(investigation_id)

    @app.get(
        "/api/v1/investigations/{investigation_id}/report",
        response_model=IncidentReport,
    )
    async def get_report(
        investigation_id: Annotated[UUID, Path()],
    ) -> IncidentReport:
        return await service.report(investigation_id)

    return app


def _error_response(
    status_code: int,
    code: str,
    message: str,
    details: dict[str, Any] | None = None,
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={
            "error": {
                "code": code,
                "message": message,
                "details": details or {},
            }
        },
    )
