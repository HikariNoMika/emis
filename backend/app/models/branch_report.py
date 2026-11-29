"""PDF reports received from other branches / field offices."""

from app.extensions import db
from app.utils.time import utcnow

from .base import TimestampMixin


class BranchReport(TimestampMixin, db.Model):
    """A PDF file uploaded from another branch, kept in the central EMIS.

    The file is stored on disk; its metadata lives here so it can be listed,
    searched and downloaded later. Original files are never modified.
    """

    __tablename__ = "branch_reports"

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(200), nullable=False)
    branch_name = db.Column(db.String(150), nullable=False, index=True)
    report_date = db.Column(db.Date, nullable=True, index=True)
    notes = db.Column(db.Text, nullable=True)

    file_name = db.Column(db.String(255), nullable=False)
    file_path = db.Column(db.String(512), nullable=False)
    file_size_bytes = db.Column(db.Integer, nullable=True)
    checksum = db.Column(db.String(64), nullable=True, index=True)

    uploaded_by_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    uploaded_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, index=True
    )

    def __repr__(self):
        return f"<BranchReport {self.title}>"
