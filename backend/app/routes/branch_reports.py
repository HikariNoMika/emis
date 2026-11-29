"""Branch report endpoints: upload, list, download and delete PDFs."""

import os

from fastapi import APIRouter, Depends, Form, Query, UploadFile
from fastapi.responses import Response

from app.schemas import BranchReportQuerySchema
from app.schemas.branch_reports import BranchReportUploadSchema
from app.services import branch_report_service
from app.utils.responses import ok, paginated
from app.utils.security import get_current_user, require_admin
from app.utils.serializers import branch_report_to_dict

branch_reports_bp = APIRouter()


class UploadAdapter:
    """Minimal file object the service can save with .save()/.read()/.seek()."""

    def __init__(self, upload: UploadFile):
        self.filename = upload.filename
        self._file = upload.file

    def tell(self):
        return self._file.tell()

    def seek(self, position):
        return self._file.seek(position)

    def read(self, size=-1):
        return self._file.read(size)

    def save(self, path):
        self._file.seek(0)
        with open(path, "wb") as target:
            while True:
                chunk = self._file.read(1024 * 1024)
                if not chunk:
                    break
                target.write(chunk)
        self._file.seek(0)


@branch_reports_bp.get("")
def list_branch_reports(
    filters: BranchReportQuerySchema = Depends(), user=Depends(get_current_user),
):
    data = filters.model_dump()
    page = branch_report_service.list_reports(
        data, data["page"], data["per_page"]
    )
    return paginated(
        [branch_report_to_dict(item) for item in page.items],
        page.page, page.per_page, page.total,
    )


@branch_reports_bp.post("/upload", status_code=201)
async def upload_branch_report(
    file: UploadFile,
    title: str = Form(...),
    branch_name: str = Form(...),
    report_date: str | None = Form(None),
    notes: str | None = Form(None),
    user=Depends(require_admin),
):
    metadata = BranchReportUploadSchema(
        title=title,
        branch_name=branch_name,
        report_date=report_date or None,
        notes=notes or None,
    ).model_dump()
    item = branch_report_service.upload(UploadAdapter(file), metadata, user.id)
    return ok(data=branch_report_to_dict(item), message="Branch report uploaded.")


@branch_reports_bp.get("/{report_id}/download")
def download_branch_report(report_id: int, user=Depends(get_current_user)):
    item = branch_report_service.get_report(report_id)
    try:
        with open(item.file_path, "rb") as handle:
            content = handle.read()
    except OSError:
        from app.services.exceptions import NotFoundError
        raise NotFoundError("Report file is missing.")
    return Response(
        content, media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{item.file_name}"'},
    )


@branch_reports_bp.delete("/{report_id}", status_code=200)
def delete_branch_report(report_id: int, user=Depends(require_admin)):
    branch_report_service.delete_report(
        branch_report_service.get_report(report_id), user.id
    )
    return ok(message="Branch report deleted.")
