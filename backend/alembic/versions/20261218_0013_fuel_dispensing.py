"""Record dispensing operators and support per-issue resettable readings.

Revision ID: 20261218_0013
Revises: 20261218_0012
"""

import sqlalchemy as sa

from alembic import op

revision = "20261218_0013"
down_revision = "20261218_0012"
branch_labels = None
depends_on = None


def _replace_equipment_guard(*, per_issue_volume: bool) -> None:
    cumulative_types = "('cumulative')" if per_issue_volume else "('cumulative', 'resettable')"
    resettable = (
        """
        OR EXISTS (
            SELECT 1 FROM fuel_meter_readings closing
            JOIN fuel_pumps p ON p.id = (
                SELECT pump_id FROM fuel_pump_assignments WHERE id = line_assignment
            )
            WHERE closing.issue_line_id = NEW.issue_line_id
              AND closing.pump_assignment_id = line_assignment
              AND closing.reading_type = 'closing'
              AND closing.meter_type_snapshot = 'resettable'
              AND p.meter_type = 'resettable'
              AND p.meter_version = closing.meter_version
              AND closing.read_at >= start_time
              AND closing.read_at <= issue_time
              AND (end_time IS NULL OR closing.read_at < end_time)
              AND closing.reading = issued_litres
              AND closing.delta_litres = issued_litres
        )
        """
        if per_issue_volume
        else ""
    )
    op.execute(
        f"""
        CREATE OR REPLACE FUNCTION fuel_guard_issue_equipment() RETURNS trigger AS $$
        DECLARE
            line_assignment uuid;
            line_unit uuid;
            line_method text;
            issued_litres numeric;
            issue_time timestamptz;
            active_unit boolean;
            active_pump boolean;
            start_time timestamptz;
            end_time timestamptz;
        BEGIN
            IF NEW.issue_line_id IS NULL THEN RETURN NEW; END IF;
            SELECT l.pump_assignment_id, l.storage_unit_id, i.issued_at,
                   l.measurement_method, l.litres
            INTO line_assignment, line_unit, issue_time, line_method, issued_litres
            FROM fuel_issue_lines l JOIN fuel_issues i ON i.id = l.issue_id
            WHERE l.id = NEW.issue_line_id;
            IF line_assignment IS NOT NULL THEN
                SELECT p.is_active, a.starts_at, a.ends_at
                INTO active_pump, start_time, end_time
                FROM fuel_pump_assignments a JOIN fuel_pumps p ON p.id = a.pump_id
                WHERE a.id = line_assignment AND a.storage_unit_id = line_unit
                FOR UPDATE OF p;
                IF active_pump IS DISTINCT FROM TRUE OR issue_time IS NULL
                   OR issue_time < start_time OR (end_time IS NOT NULL AND issue_time >= end_time)
                THEN
                    RAISE EXCEPTION 'Pump is inactive or assignment is not effective';
                END IF;
                IF line_method = 'meter' AND NOT (EXISTS (
                    SELECT 1 FROM fuel_meter_readings opening
                    JOIN fuel_meter_readings closing
                      ON closing.issue_line_id = opening.issue_line_id
                    JOIN fuel_pumps p ON p.id = (
                        SELECT pump_id FROM fuel_pump_assignments WHERE id = line_assignment
                    )
                    WHERE opening.issue_line_id = NEW.issue_line_id
                      AND opening.pump_assignment_id = line_assignment
                      AND closing.pump_assignment_id = line_assignment
                      AND opening.reading_type = 'opening'
                      AND closing.reading_type = 'closing'
                      AND opening.meter_type_snapshot IN {cumulative_types}
                      AND opening.meter_type_snapshot = closing.meter_type_snapshot
                      AND p.meter_type = closing.meter_type_snapshot
                      AND opening.meter_version = closing.meter_version
                      AND p.meter_version = closing.meter_version
                      AND opening.read_at < closing.read_at
                      AND opening.read_at >= start_time
                      AND (end_time IS NULL OR closing.read_at < end_time)
                      AND closing.reading - opening.reading = issued_litres
                      AND closing.delta_litres = issued_litres
                      AND NOT EXISTS (
                          SELECT 1 FROM fuel_meter_readings middle
                          JOIN fuel_pump_assignments a ON a.id = middle.pump_assignment_id
                          WHERE a.pump_id = p.id
                            AND middle.read_at >= opening.read_at
                            AND middle.read_at <= closing.read_at
                            AND middle.id <> opening.id AND middle.id <> closing.id
                      )
                ) {resettable}) THEN
                    RAISE EXCEPTION 'Fuel issue meter readings do not match issued litres';
                END IF;
            END IF;
            SELECT is_active INTO active_unit FROM fuel_storage_units
            WHERE id = line_unit FOR UPDATE;
            IF active_unit IS DISTINCT FROM TRUE THEN
                RAISE EXCEPTION 'Fuel storage unit is inactive';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )


def upgrade() -> None:
    op.add_column("fuel_issues", sa.Column("driver_or_operator", sa.String(200)))
    op.add_column("fuel_issue_lines", sa.Column("meter_type_snapshot", sa.String(20)))
    op.add_column("fuel_issue_lines", sa.Column("meter_version_snapshot", sa.Integer()))
    op.create_check_constraint(
        op.f("ck_fuel_issue_lines_meter_type_snapshot_valid"),
        "fuel_issue_lines",
        "meter_type_snapshot IS NULL OR "
        "meter_type_snapshot IN ('unknown', 'cumulative', 'resettable')",
    )
    op.create_check_constraint(
        op.f("ck_fuel_issue_lines_meter_version_snapshot_nonnegative"),
        "fuel_issue_lines",
        "meter_version_snapshot IS NULL OR meter_version_snapshot >= 0",
    )
    _replace_equipment_guard(per_issue_volume=True)


def downgrade() -> None:
    op.execute(
        """
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM fuel_issues WHERE driver_or_operator IS NOT NULL)
               OR EXISTS (SELECT 1 FROM fuel_issue_lines WHERE meter_type_snapshot IS NOT NULL
                          OR meter_version_snapshot IS NOT NULL)
            THEN RAISE EXCEPTION 'Cannot discard recorded fuel dispensing details';
            END IF;
        END $$
        """
    )
    _replace_equipment_guard(per_issue_volume=False)
    op.drop_constraint(
        op.f("ck_fuel_issue_lines_meter_version_snapshot_nonnegative"),
        "fuel_issue_lines",
        type_="check",
    )
    op.drop_constraint(
        op.f("ck_fuel_issue_lines_meter_type_snapshot_valid"), "fuel_issue_lines", type_="check"
    )
    op.drop_column("fuel_issue_lines", "meter_version_snapshot")
    op.drop_column("fuel_issue_lines", "meter_type_snapshot")
    op.drop_column("fuel_issues", "driver_or_operator")
