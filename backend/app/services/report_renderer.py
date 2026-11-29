"""Render normalized report content to PDF, Excel or Word.

One renderer for every report type keeps the three formats consistent.
"""

from app.utils.time import utcnow


def _chart_series(chart):
    """Convert [{time, value}] points into the {day: value} map _trend_figure needs."""
    result = {}
    for item in chart.get("series", []):
        values = {}
        for point in item.get("points", []):
            moment = point.get("time")
            if moment is None:
                continue
            day = str(moment)[:10]
            values[day] = point.get("value")
        if values:
            result[item.get("name") or "Station"] = values
    return result


def render(path, fmt, content, title, date_from, date_to, station=None):
    if fmt == "docx":
        return _docx(path, content, title, date_from, date_to, station)
    if fmt == "xlsx":
        return _xlsx(path, content, title, date_from, date_to, station)
    return _pdf(path, content, title, date_from, date_to, station)


def _period(date_from, date_to):
    def readable(value):
        return value.strftime("%B %d, %Y") if value else "—"
    return f"{readable(date_from)} to {readable(date_to)}"


def _docx(path, content, title, date_from, date_to, station):
    from docx import Document
    from docx.shared import Inches

    doc = Document()
    doc.add_heading(title, 0)
    doc.add_paragraph(f"Station: {station.name} ({station.station_code})" if station else "Station: All stations")
    doc.add_paragraph(f"Reporting period: {_period(date_from, date_to)}")
    doc.add_paragraph(f"Generated: {utcnow().strftime('%B %d, %Y %I:%M %p')}")
    doc.add_paragraph(content.get("intro", ""))

    for section in content.get("sections", []):
        doc.add_heading(section["title"], level=1)
        for text in section.get("paragraphs", []):
            doc.add_paragraph(f"- {text}")
        table = section.get("table")
        if table:
            t = doc.add_table(rows=1, cols=len(table["headers"]))
            t.style = "Table Grid"
            for i, header in enumerate(table["headers"]):
                t.rows[0].cells[i].text = str(header)
            for row in table["rows"]:
                cells = t.add_row().cells
                for i, value in enumerate(row[: len(table["headers"])]):
                    cells[i].text = "" if value is None else str(value)
        chart = section.get("chart")
        if chart and chart.get("series"):
            try:
                from app.services.quarterly_report_service import _trend_figure
                image = _trend_figure(_chart_series(chart), chart["title"], chart.get("unit", ""))
                if image:
                    if hasattr(image, "seek"):
                        image.seek(0)
                    doc.add_picture(image, width=Inches(6.4))
            except Exception:
                pass
    doc.save(path)


def _xlsx(path, content, title, date_from, date_to, station):
    from openpyxl import Workbook
    from openpyxl.styles import Font

    wb = Workbook()
    info = wb.active
    info.title = "Report info"
    info.append(["Report title", title])
    info.append(["Station", station.name if station else "All stations"])
    info.append(["Period", _period(date_from, date_to)])
    info.append(["Generated", utcnow().isoformat()])
    info.append(["Notes", content.get("intro", "")])
    for cell in info[1]:
        cell.font = Font(bold=True)

    sheet_no = 0
    for section in content.get("sections", []):
        table = section.get("table")
        if not table:
            continue
        sheet_no += 1
        ws = wb.create_sheet(section["title"][:31] or f"Sheet {sheet_no}")
        for text in section.get("paragraphs", []):
            ws.append([text])
        if section.get("paragraphs"):
            ws.append([])
        ws.append(list(table["headers"]))
        for cell in ws[ws.max_row]:
            cell.font = Font(bold=True)
        for row in table["rows"]:
            ws.append(list(row))
    wb.save(path)


def _pdf(path, content, title, date_from, date_to, station):
    from io import BytesIO

    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import (
        Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle,
    )

    styles = getSampleStyleSheet()
    doc = SimpleDocTemplate(path, pagesize=A4, title=title)
    story = [Paragraph(title, styles["Title"]), Spacer(1, 8)]
    story.append(Paragraph(f"<b>Station:</b> {station.name if station else 'All stations'}", styles["Normal"]))
    story.append(Paragraph(f"<b>Reporting period:</b> {_period(date_from, date_to)}", styles["Normal"]))
    story.append(Paragraph(f"<b>Generated:</b> {utcnow().strftime('%B %d, %Y %I:%M %p')}", styles["Normal"]))
    story.append(Paragraph(content.get("intro", ""), styles["Normal"]))
    story.append(Spacer(1, 10))

    for section in content.get("sections", []):
        story.append(Paragraph(section["title"], styles["Heading2"]))
        for text in section.get("paragraphs", []):
            story.append(Paragraph(f"- {text}", styles["Normal"]))
        table = section.get("table")
        if table:
            rows = [list(table["headers"])] + [list(r) for r in table["rows"]]
            t = Table(rows, repeatRows=1)
            t.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#174a7c")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTSIZE", (0, 0), (-1, -1), 6.5),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]))
            story.append(t)
        chart = section.get("chart")
        if chart and chart.get("series"):
            try:
                from app.services.quarterly_report_service import _trend_figure
                image_bytes = _trend_figure(_chart_series(chart), chart["title"], chart.get("unit", ""))
                if image_bytes:
                    if hasattr(image_bytes, "seek"):
                        image_bytes.seek(0)
                    story.append(Image(image_bytes, width=460, height=150))
            except Exception as exc:
                import logging
                logging.getLogger(__name__).warning("report chart skipped: %s", exc)
        story.append(Spacer(1, 10))
    doc.build(story)
