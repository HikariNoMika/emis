"""Schemas for branch PDF reports."""

from datetime import date
from typing import Optional

from pydantic import BaseModel, Field


class BranchReportUploadSchema(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    branch_name: str = Field(min_length=1, max_length=150)
    report_date: Optional[date] = None
    notes: Optional[str] = None


class BranchReportQuerySchema(BaseModel):
    branch_name: Optional[str] = None
    page: int = Field(default=1, ge=1)
    per_page: int = Field(default=25, ge=1, le=100)
