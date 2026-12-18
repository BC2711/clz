from __future__ import annotations

import csv
from datetime import date, datetime
from decimal import Decimal
from html import escape
from io import BytesIO, StringIO
from typing import Any
from uuid import UUID


def _text(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, (Decimal, UUID)):
        return str(value)
    return str(value)


def _safe_cell(value: object) -> object:
    if isinstance(value, str) and value.lstrip(" \t\r\n").startswith(("=", "+", "-", "@")):
        return f"'{value}"
    return value


def csv_bytes(columns: list[str], rows: list[dict[str, object]]) -> bytes:
    output = StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(columns)
    for row in rows:
        writer.writerow([_text(_safe_cell(row.get(column))) for column in columns])
    return output.getvalue().encode("utf-8-sig")


def xlsx_bytes(
    report_name: str,
    columns: list[str],
    rows: list[dict[str, object]],
    *,
    preserve_decimal: bool = False,
) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill

    workbook = Workbook(write_only=False)
    worksheet = workbook.active
    worksheet.title = report_name.replace("-", "_")[:31]
    worksheet.append(columns)
    for cell in worksheet[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill(fill_type="solid", fgColor="25476A")
    for row in rows:
        values: list[Any] = []
        for column in columns:
            value = _safe_cell(row.get(column))
            if isinstance(value, UUID):
                value = str(value)
            elif isinstance(value, Decimal):
                value = str(value) if preserve_decimal else float(value)
            elif isinstance(value, datetime) and value.tzinfo is not None:
                value = value.isoformat()
            values.append(value)
        worksheet.append(values)
    worksheet.freeze_panes = "A2"
    worksheet.auto_filter.ref = worksheet.dimensions
    for column_cells in worksheet.columns:
        column_letter = column_cells[0].column_letter
        max_width = max(
            (len(_text(cell.value)) for cell in column_cells if cell.value is not None),
            default=10,
        )
        worksheet.column_dimensions[column_letter].width = min(max(max_width + 2, 12), 42)
    output = BytesIO()
    workbook.save(output)
    return output.getvalue()


def pdf_bytes(
    report_name: str,
    columns: list[str],
    rows: list[dict[str, object]],
) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_LEFT
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import (
        Paragraph,
        SimpleDocTemplate,
        Spacer,
        Table,
        TableStyle,
    )

    output = BytesIO()
    document = SimpleDocTemplate(
        output,
        pagesize=landscape(A4),
        leftMargin=10 * mm,
        rightMargin=10 * mm,
        topMargin=10 * mm,
        bottomMargin=10 * mm,
    )
    styles = getSampleStyleSheet()
    cell_style = ParagraphStyle(
        "ReportCell",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=6,
        leading=7,
        alignment=TA_LEFT,
        spaceAfter=0,
    )
    header_style = ParagraphStyle(
        "ReportHeader",
        parent=cell_style,
        fontName="Helvetica-Bold",
        textColor=colors.white,
    )
    table_data = [[Paragraph(escape(column), header_style) for column in columns]]
    for row in rows:
        table_data.append(
            [Paragraph(escape(_text(row.get(column))), cell_style) for column in columns]
        )
    available_width = landscape(A4)[0] - document.leftMargin - document.rightMargin
    table = Table(
        table_data,
        colWidths=[available_width / max(len(columns), 1)] * len(columns),
        repeatRows=1,
        splitByRow=1,
        splitInRow=1,
    )
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#25476A")),
                ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#B8C2CC")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 3),
                ("RIGHTPADDING", (0, 0), (-1, -1), 3),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F2F5F8")]),
            ]
        )
    )
    document.build(
        [
            Paragraph(
                f"CLZ report: {escape(report_name.replace('-', ' ').title())}",
                styles["Title"],
            ),
            Spacer(1, 4 * mm),
            table,
        ]
    )
    return output.getvalue()
