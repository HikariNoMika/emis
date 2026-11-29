"""Storage for PDF reports received from other branches."""

import hashlib
import os
import uuid

from app.config import get_settings
from app.extensions import db
from app.models import BranchReport

from .audit_service import log_action


def _checksum(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def list_reports(filters, page, per_page):
    query = BranchReport.query
    if filters.get("branch_name"):
        query = query.filter(
            BranchReport.branch_name.ilike(f"%{filters['branch_name']}%")
        )
    return query.order_by(BranchReport.uploaded_at.desc()).paginate(
        page=page, per_page=per_page, error_out=False
    )


def get_report(report_id):
    item = db.session.get(BranchReport, report_id)
    if item is None:
        from .exceptions import NotFoundError
        raise NotFoundError("Branch report not found.")
    return item


def upload(file_storage, metadata, user_id):
    """Save the PDF on disk and register its metadata. Rejects duplicates."""
    from .exceptions import ValidationAppError

    original_name = file_storage.filename or ""
    if not original_name.lower().endswith(".pdf"):
        raise ValidationAppError("Only PDF files are accepted.")

    checksum = _checksum_from_storage(file_storage)
    existing = BranchReport.query.filter_by(checksum=checksum).first()
    if existing:
        raise ValidationAppError(
            f"This PDF was already uploaded as '{existing.title}'."
        )

    folder = os.path.join(get_settings().REPORT_FOLDER, "branch")
    os.makedirs(folder, exist_ok=True)
    stored_name = f"{uuid.uuid4().hex}.pdf"
    path = os.path.join(folder, stored_name)

    file_storage.save(path)
    file_storage.seek(0)

    item = BranchReport(
        title=metadata["title"],
        branch_name=metadata["branch_name"],
        report_date=metadata.get("report_date"),
        notes=metadata.get("notes"),
        file_name=os.path.basename(original_name),
        file_path=path,
        file_size_bytes=os.path.getsize(path),
        checksum=checksum,
        uploaded_by_id=user_id,
    )
    db.session.add(item)
    db.session.flush()
    log_action(
        "BRANCH_REPORT_UPLOADED", "branch_reports",
        record_identifier=item.title, user_id=user_id, commit=False,
    )
    db.session.commit()
    return item


def _checksum_from_storage(file_storage):
    digest = hashlib.sha256()
    position = file_storage.tell()
    file_storage.seek(0)
    for chunk in iter(lambda: file_storage.read(1024 * 1024), b""):
        digest.update(chunk)
    file_storage.seek(position)
    return digest.hexdigest()


def delete_report(item, user_id):
    """Delete the metadata record and its stored PDF file."""
    path = item.file_path
    db.session.delete(item)
    log_action(
        "BRANCH_REPORT_DELETED", "branch_reports",
        record_identifier=item.title, user_id=user_id, commit=False,
    )
    db.session.commit()
    try:
        if os.path.exists(path):
            os.remove(path)
    except OSError:
        pass
