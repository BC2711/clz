"""Add fuel pump management and safeguards.

Revision ID: 20261217_0010
Revises: 20261217_0009
"""

import uuid

import sqlalchemy as sa

from alembic import op

revision = "20261217_0010"
down_revision = "20261217_0009"
branch_labels = None
depends_on = None

_PERMISSIONS = {
    "fuel:read": "View fuel storage, pumps, readings, and movements.",
    "fuel:manage": "Manage fuel storage, pumps, assignments, and meter readings.",
}
_GRANTS = {
    "stores": ("fuel:read", "fuel:manage"),
    "system_administrator": ("fuel:read", "fuel:manage"),
}


def _stable_id(kind: str, code: str) -> uuid.UUID:
    return uuid.uuid5(uuid.NAMESPACE_URL, f"clz-stores:{kind}:{code}")


def upgrade() -> None:
    op.execute(
        """
        DO $$ BEGIN
            IF EXISTS (
                SELECT 1 FROM fuel_pump_assignments a
                JOIN fuel_storage_units s ON s.id = a.storage_unit_id
                GROUP BY a.pump_id HAVING COUNT(DISTINCT s.fuel_type_id) > 1
            ) OR EXISTS (
                SELECT 1 FROM fuel_receipt_lines l
                JOIN fuel_storage_units s ON s.id = l.storage_unit_id
                GROUP BY l.receipt_id HAVING COUNT(DISTINCT s.fuel_type_id) > 1
            ) THEN
                RAISE EXCEPTION 'Existing fuel history mixes fuel types; review before migration';
            END IF;
        END $$
        """
    )
    op.add_column("fuel_pumps", sa.Column("serial_number", sa.String(150)))
    op.add_column(
        "fuel_pumps", sa.Column("meter_version", sa.Integer(), server_default="0", nullable=False)
    )
    op.create_check_constraint(
        op.f("ck_fuel_pumps_serial_nonempty"),
        "fuel_pumps",
        "serial_number IS NULL OR length(trim(serial_number)) > 0",
    )
    op.create_check_constraint(
        op.f("ck_fuel_pumps_meter_version_nonnegative"), "fuel_pumps", "meter_version >= 0"
    )
    op.add_column(
        "fuel_meter_readings",
        sa.Column("meter_type_snapshot", sa.String(20), server_default="unknown", nullable=False),
    )
    op.add_column(
        "fuel_meter_readings",
        sa.Column("meter_version", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column("fuel_meter_readings", sa.Column("delta_litres", sa.Numeric(20, 6)))
    op.create_check_constraint(
        op.f("ck_fuel_meter_readings_meter_type_snapshot_valid"),
        "fuel_meter_readings",
        "meter_type_snapshot IN ('unknown', 'cumulative', 'resettable')",
    )
    op.create_check_constraint(
        op.f("ck_fuel_meter_readings_meter_version_nonnegative"),
        "fuel_meter_readings",
        "meter_version >= 0",
    )
    op.create_check_constraint(
        op.f("ck_fuel_meter_readings_delta_nonnegative"),
        "fuel_meter_readings",
        "delta_litres IS NULL OR delta_litres >= 0",
    )
    connection = op.get_bind()
    for code, description in _PERMISSIONS.items():
        connection.execute(
            sa.text(
                "INSERT INTO permissions (id, code, description) VALUES (:id, :code, :description) "
                "ON CONFLICT (code) DO NOTHING"
            ).bindparams(sa.bindparam("id", type_=sa.Uuid())),
            {"id": _stable_id("permission", code), "code": code, "description": description},
        )
    for role, codes in _GRANTS.items():
        for code in codes:
            connection.execute(
                sa.text(
                    "INSERT INTO role_permissions (id, role_id, permission_id) "
                    "SELECT :id, roles.id, permissions.id FROM roles, permissions "
                    "WHERE roles.code = :role AND permissions.code = :code "
                    "ON CONFLICT (role_id, permission_id) DO NOTHING"
                ).bindparams(sa.bindparam("id", type_=sa.Uuid())),
                {
                    "id": _stable_id("role-permission", f"{role}:{code}"),
                    "role": role,
                    "code": code,
                },
            )
    op.execute(
        """
        CREATE FUNCTION fuel_guard_assignment_fuel() RETURNS trigger AS $$
        DECLARE
            assigned_type uuid;
        BEGIN
            PERFORM 1 FROM fuel_pumps WHERE id = NEW.pump_id FOR UPDATE;
            SELECT fuel_type_id INTO assigned_type FROM fuel_storage_units
            WHERE id = NEW.storage_unit_id FOR UPDATE;
            IF EXISTS (
                SELECT 1 FROM fuel_pump_assignments a
                JOIN fuel_storage_units s ON s.id = a.storage_unit_id
                WHERE a.pump_id = NEW.pump_id AND s.fuel_type_id <> assigned_type
            ) THEN
                RAISE EXCEPTION 'A pump cannot be assigned to different fuel types';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE FUNCTION fuel_guard_receipt_fuel() RETURNS trigger AS $$
        DECLARE
            allocated_type uuid;
        BEGIN
            PERFORM 1 FROM fuel_receipts WHERE id = NEW.receipt_id FOR UPDATE;
            SELECT fuel_type_id INTO allocated_type FROM fuel_storage_units
            WHERE id = NEW.storage_unit_id FOR UPDATE;
            IF EXISTS (
                SELECT 1 FROM fuel_receipt_lines l
                JOIN fuel_storage_units s ON s.id = l.storage_unit_id
                WHERE l.receipt_id = NEW.receipt_id AND l.id <> NEW.id
                  AND s.fuel_type_id <> allocated_type
            ) THEN
                RAISE EXCEPTION 'Fuel receipt allocations cannot mix fuel types';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER fuel_receipt_line_fuel BEFORE INSERT OR UPDATE ON fuel_receipt_lines
        FOR EACH ROW EXECUTE FUNCTION fuel_guard_receipt_fuel()
        """
    )
    op.execute(
        """
        CREATE TRIGGER fuel_assignment_fuel BEFORE INSERT OR UPDATE ON fuel_pump_assignments
        FOR EACH ROW EXECUTE FUNCTION fuel_guard_assignment_fuel()
        """
    )
    op.execute(
        """
        CREATE FUNCTION fuel_reject_assignment_delete() RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'Fuel pump assignments are historical and cannot be deleted';
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER fuel_assignment_no_delete BEFORE DELETE ON fuel_pump_assignments
        FOR EACH ROW EXECUTE FUNCTION fuel_reject_assignment_delete()
        """
    )
    op.execute(
        """
        CREATE FUNCTION fuel_guard_assigned_storage_type() RETURNS trigger AS $$
        BEGIN
            IF NEW.fuel_type_id <> OLD.fuel_type_id AND (
                EXISTS (SELECT 1 FROM fuel_pump_assignments WHERE storage_unit_id = OLD.id)
                OR EXISTS (SELECT 1 FROM fuel_receipt_lines WHERE storage_unit_id = OLD.id)
                OR EXISTS (SELECT 1 FROM fuel_issue_lines WHERE storage_unit_id = OLD.id)
            ) THEN
                RAISE EXCEPTION 'Fuel type cannot change after an allocation or assignment';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER fuel_storage_assignment_type BEFORE UPDATE ON fuel_storage_units
        FOR EACH ROW EXECUTE FUNCTION fuel_guard_assigned_storage_type()
        """
    )
    op.execute(
        """
        CREATE FUNCTION fuel_guard_issue_equipment() RETURNS trigger AS $$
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
                IF line_method = 'meter' AND NOT EXISTS (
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
                      AND opening.meter_type_snapshot IN ('cumulative', 'resettable')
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
                ) THEN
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
    op.execute(
        """
        CREATE TRIGGER fuel_issue_equipment BEFORE INSERT ON fuel_stock_movements
        FOR EACH ROW EXECUTE FUNCTION fuel_guard_issue_equipment()
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM fuel_meter_readings)
               OR EXISTS (SELECT 1 FROM fuel_pumps WHERE serial_number IS NOT NULL)
            THEN RAISE EXCEPTION 'Cannot downgrade while pump measurements or serials exist';
            END IF;
        END $$
        """
    )
    op.execute("DROP TRIGGER fuel_issue_equipment ON fuel_stock_movements")
    op.execute("DROP FUNCTION fuel_guard_issue_equipment()")
    op.execute("DROP TRIGGER fuel_storage_assignment_type ON fuel_storage_units")
    op.execute("DROP FUNCTION fuel_guard_assigned_storage_type()")
    op.execute("DROP TRIGGER fuel_assignment_no_delete ON fuel_pump_assignments")
    op.execute("DROP FUNCTION fuel_reject_assignment_delete()")
    op.execute("DROP TRIGGER fuel_assignment_fuel ON fuel_pump_assignments")
    op.execute("DROP FUNCTION fuel_guard_assignment_fuel()")
    op.execute("DROP TRIGGER fuel_receipt_line_fuel ON fuel_receipt_lines")
    op.execute("DROP FUNCTION fuel_guard_receipt_fuel()")
    op.drop_constraint(
        op.f("ck_fuel_meter_readings_delta_nonnegative"), "fuel_meter_readings", type_="check"
    )
    op.drop_constraint(
        op.f("ck_fuel_meter_readings_meter_version_nonnegative"),
        "fuel_meter_readings",
        type_="check",
    )
    op.drop_constraint(
        op.f("ck_fuel_meter_readings_meter_type_snapshot_valid"),
        "fuel_meter_readings",
        type_="check",
    )
    op.drop_column("fuel_meter_readings", "delta_litres")
    op.drop_column("fuel_meter_readings", "meter_version")
    op.drop_column("fuel_meter_readings", "meter_type_snapshot")
    op.drop_constraint(op.f("ck_fuel_pumps_meter_version_nonnegative"), "fuel_pumps", type_="check")
    op.drop_constraint(op.f("ck_fuel_pumps_serial_nonempty"), "fuel_pumps", type_="check")
    op.drop_column("fuel_pumps", "meter_version")
    op.drop_column("fuel_pumps", "serial_number")
