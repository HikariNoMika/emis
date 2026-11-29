"""Type-specific report content, rendered identically to PDF, Excel and Word.

Each builder returns a normalized structure:
    {
      "intro": str,
      "sections": [
        {"title": str, "paragraphs": [str], "table": {"headers": [...], "rows": [[...]]},
         "chart": {"title": str, "unit": str, "series": [{"name": str, "points": [...]}]}}
      ],
    }
The renderer turns this into the requested file format.
"""

from collections import defaultdict
from datetime import timezone

from app.extensions import db
from app.models import (
    DataQualityFlag,
    ImportBatch,
    MaintenanceRecord,
    Measurement,
    MeasurementType,
    Sensor,
    Station,
)

from . import measurement_service as ms
from . import sensor_service
from .report_service import data_quality_notes


def _fmt(value, digits=2):
    if value is None:
        return "-"
    if isinstance(value, float):
        return f"{value:.{digits}f}"
    return str(value)


def _when(value):
    if value is None:
        return "-"
    return value.strftime("%B %d, %Y") if hasattr(value, "strftime") else str(value)[:19]


def _station(station_id):
    return db.session.get(Station, station_id) if station_id else None


def _scoped_measurements(station_id, date_from, date_to, type_ids=None):
    q = Measurement.query
    if station_id:
        q = q.filter(Measurement.station_id == station_id)
    if type_ids:
        q = q.filter(Measurement.measurement_type_id.in_(type_ids))
    if date_from:
        q = q.filter(Measurement.observation_time >= date_from)
    if date_to:
        q = q.filter(Measurement.observation_time <= date_to)
    return q


def _stats_and_points(station_id, types, date_from, date_to):
    rows = []
    charts = []
    for mt in types:
        params = {"station_id": station_id, "measurement_type_id": mt.id} if station_id else {"measurement_type_id": mt.id}
        stats = ms.statistics_for(params, date_from, date_to)
        series = ms.trends(
            {"station_id": station_id, "measurement_type_ids": [mt.id], "interval_minutes": 60},
            date_from, date_to,
        )
        points = series[0]["points"] if series else []
        low = _scoped_measurements(station_id, date_from, date_to, [mt.id]).order_by(
            Measurement.normalized_value.asc()
        ).first()
        high = _scoped_measurements(station_id, date_from, date_to, [mt.id]).order_by(
            Measurement.normalized_value.desc()
        ).first()
        rows.append([
            mt.name, mt.unit or "", _fmt(stats.get("observations"), 0),
            _fmt(stats.get("min")), _fmt(stats.get("max")), _fmt(stats.get("average")),
            _fmt(stats.get("median")), _fmt(stats.get("total")),
            _fmt(low.normalized_value) if low and low.normalized_value is not None else "-",
            _when(low.observation_time) if low else "-",
            _fmt(high.normalized_value) if high and high.normalized_value is not None else "-",
            _when(high.observation_time) if high else "-",
        ])
        if points:
            charts.append({
                "title": f"{mt.name} trend", "unit": mt.unit or "",
                "series": [{"name": _station(station_id).name if station_id else "All stations", "points": points}],
            })
    return rows, charts


def _stats_table():
    return [
        "Parameter", "Unit", "N", "Min", "Max", "Average", "Median", "Total",
        "Lowest", "Lowest at", "Highest", "Highest at",
    ]


def _rainfall(payload, df, dt):
    types = [t for t in MeasurementType.query.all() if t.code in ("rainfall", "max_rainfall_rate", "rainfall_accumulation")]
    sid = payload.get("station_id")
    rows, charts = _stats_and_points(sid, types, df, dt)
    station = _station(sid)
    sections = [
        {"title": "Rainfall statistics", "paragraphs": [],
         "table": {"headers": _stats_table(), "rows": rows}},
    ] + [{"title": "Rainfall trend", "paragraphs": [], "chart": c} for c in charts]
    return {
        "intro": f"Rainfall analysis for {station.name if station else 'all stations'} in the selected period. All values are stored readings; missing readings are not zero.",
        "sections": sections,
    }


def _trends(payload, df, dt):
    sid = payload.get("station_id")
    allowed = payload.get("measurement_type_ids") or []
    types = [t for t in MeasurementType.query.order_by(MeasurementType.id).all() if not allowed or t.id in allowed]
    rows, charts = _stats_and_points(sid, types, df, dt)
    return {
        "intro": "Statistical summaries and trend figures for every included parameter. Missing intervals are left blank, never drawn as zero.",
        "sections": [
            {"title": "Parameter statistics", "paragraphs": [],
             "table": {"headers": _stats_table(), "rows": rows}},
        ] + [{"title": c["title"], "paragraphs": [], "chart": c} for c in charts],
    }


def _period_report(payload, df, dt):
    sid = payload.get("station_id")
    station = _station(sid)
    allowed = payload.get("measurement_type_ids") or []
    types = [t for t in MeasurementType.query.order_by(MeasurementType.id).all() if not allowed or t.id in allowed]
    rows, charts = _stats_and_points(sid, types, df, dt)
    return {
        "intro": f"Environmental summary for {station.name if station else 'all stations'}. Every figure is computed from stored measurements.",
        "sections": [
            {"title": "Statistical summary", "paragraphs": [],
             "table": {"headers": _stats_table(), "rows": rows}},
        ] + [{"title": c["title"], "paragraphs": [], "chart": c} for c in charts],
    }


def _station_performance(payload, df, dt):
    allowed = payload.get("measurement_type_ids") or []
    types = [t for t in MeasurementType.query.order_by(MeasurementType.id).all() if not allowed or t.id in allowed]
    stations = Station.query.filter_by(is_archived=False).order_by(Station.id).all()
    rows = []
    for station in stations:
        q = _scoped_measurements(station.id, df, dt, [t.id for t in types])
        count = q.count()
        distinct_times = q.with_entities(Measurement.observation_time).distinct().count()
        latest = q.order_by(Measurement.observation_time.desc()).first()
        rows.append([
            station.name, station.station_code, station.operational_status,
            str(count), str(distinct_times), _when(latest.observation_time) if latest else "-",
            _fmt(station.latitude), _fmt(station.longitude),
        ])
    return {
        "intro": "Station-level performance and coverage for the selected period. archived stations are excluded.",
        "sections": [
            {"title": "Station performance", "paragraphs": [],
             "table": {
                 "headers": ["Station", "Code", "Status", "Readings", "Distinct times", "Latest reading", "Latitude", "Longitude"],
                 "rows": rows,
             }},
        ],
    }


def _sensor_health(payload, df, dt):
    sid = payload.get("station_id")
    stations = [ _station(sid) ] if sid else Station.query.filter_by(is_archived=False).order_by(Station.id).all()
    rows = []
    for station in stations:
        if not station:
            continue
        for sensor in Sensor.query.filter_by(station_id=station.id).order_by(Sensor.port_number).all():
            h = sensor_service.sensor_health(sensor)
            rows.append([
                station.name, str(sensor.port_number or "-"), sensor.name,
                _when(h.get("latest_observation_time")),
                _fmt(h.get("data_freshness_minutes"), 0),
                "YES" if h.get("calibration_due") else "NO",
                str(h.get("maintenance_record_count", 0)),
                str(h.get("measurement_count", 0)),
            ])
    return {
        "intro": "Sensor inventory and health derived from stored readings and maintenance records. Connectivity is not reported for uploaded data.",
        "sections": [
            {"title": "Sensor health", "paragraphs": [],
             "table": {
                 "headers": ["Station", "Port", "Sensor", "Latest reading", "Freshness (min)", "Calibration due", "Maintenance records", "Readings"],
                 "rows": rows,
             }},
        ],
    }


def _data_quality(payload, df, dt):
    q = DataQualityFlag.query
    if payload.get("station_id"):
        q = q.filter(DataQualityFlag.station_id == payload["station_id"])
    if df:
        q = q.filter(DataQualityFlag.observation_time >= df)
    if dt:
        q = q.filter(DataQualityFlag.observation_time <= dt)
    flags = q.order_by(DataQualityFlag.created_at.desc()).limit(200).all()
    by_status, by_severity = defaultdict(int), defaultdict(int)
    for f in flags:
        by_status[f.quality_status] += 1
        by_severity[f.severity] += 1
    return {
        "intro": "Quality flags explain why a reading needs investigation. Source values are always preserved unchanged.",
        "sections": [
            {"title": "Flag summary", "paragraphs": [],
             "table": {"headers": ["Group", "Category", "Count"],
                       "rows": [["Status", k, str(v)] for k, v in sorted(by_status.items())] +
                               [["Severity", k, str(v)] for k, v in sorted(by_severity.items())]}},
            {"title": "Recent flags", "paragraphs": [],
             "table": {
                 "headers": ["Rule", "Status", "Severity", "Explanation", "Observed at"],
                 "rows": [[f.rule_code, f.quality_status, f.severity, (f.explanation or "")[:90], _when(f.observation_time)] for f in flags],
             }},
        ],
    }


def _import_summary(payload, df, dt):
    q = ImportBatch.query
    if payload.get("station_id"):
        q = q.filter(ImportBatch.station_id == payload["station_id"])
    batches = q.order_by(ImportBatch.file_imported_at.desc()).limit(200).all()
    return {
        "intro": "History of preserved source files. A duplicate row is skipped, never used to overwrite a reading.",
        "sections": [
            {"title": "Imported files", "paragraphs": [],
             "table": {
                 "headers": ["Batch", "File", "Status", "Rows", "Imported", "Duplicates", "Uploaded"],
                 "rows": [[b.batch_number, b.original_filename, b.status, str(b.total_rows or 0),
                           str(b.imported_rows or 0), str(b.duplicate_rows or 0), _when(b.file_imported_at)] for b in batches],
             }},
        ],
    }


def _maintenance(payload, df, dt):
    q = MaintenanceRecord.query
    if payload.get("station_id"):
        q = q.filter(MaintenanceRecord.station_id == payload["station_id"])
    if df:
        q = q.filter(MaintenanceRecord.maintenance_date >= df.date())
    if dt:
        q = q.filter(MaintenanceRecord.maintenance_date <= dt.date())
    records = q.order_by(MaintenanceRecord.maintenance_date.desc()).limit(200).all()
    return {
        "intro": "Maintenance and calibration work logged against stations and sensors.",
        "sections": [
            {"title": "Maintenance records", "paragraphs": [],
             "table": {
                 "headers": ["Station", "Type", "Date", "Performed by", "Findings", "Next due"],
                 "rows": [[_station(r.station_id).name if _station(r.station_id) else str(r.station_id),
                           r.maintenance_type, _when(r.maintenance_date), r.performed_by or "-",
                           (r.findings or "")[:80], _when(r.next_maintenance_date)] for r in records],
             }},
        ],
    }


BUILDERS = {
    "rainfall": _rainfall,
    "environmental_trends": _trends,
    "daily": _period_report,
    "weekly": _period_report,
    "monthly": _period_report,
    "station_performance": _station_performance,
    "sensor_health": _sensor_health,
    "data_quality": _data_quality,
    "import_summary": _import_summary,
    "maintenance_calibration": _maintenance,
}


def build_content(report_type, payload, date_from, date_to):
    builder = BUILDERS.get(report_type)
    if builder is None:
        return None
    return builder(payload, date_from, date_to)


def append_quality_notes(content, station=None):
    content.setdefault("sections", []).append({
        "title": "Data quality notes",
        "paragraphs": data_quality_notes(station),
    })
    return content
