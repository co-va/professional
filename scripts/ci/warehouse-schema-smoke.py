"""Portable relational-contract smoke. PostgreSQL integration is separate."""
import sqlite3
from pathlib import Path

db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys=ON")
db.executescript(Path("backend/inventory/schema.sql").read_text())
columns = {row[1] for row in db.execute("PRAGMA table_info(warehouse_item)")}
assert columns == {"tenant_id", "item_id", "name", "code", "receipt_unit", "accounting_unit",
                   "pieces_per_package", "measured_amount", "tare_weight", "can_consume", "can_sell"}
db.execute("INSERT INTO warehouse_item VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
           ("a", "11N", "Краситель", None, "шт.", "г", None, 100, 15, True, False))
db.execute("INSERT INTO warehouse_item VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
           ("a", "amp", "Ампулы", None, "уп.", "шт.", 10, None, None, True, True))
def invalid(sql, args):
    try:
        db.execute(sql, args)
    except sqlite3.IntegrityError:
        return
    raise AssertionError("Invalid data accepted")
invalid("UPDATE warehouse_item SET accounting_unit=? WHERE item_id='11N'", ("гр.",))
invalid("UPDATE warehouse_item SET pieces_per_package=? WHERE item_id='11N'", (10,))
invalid("UPDATE warehouse_item SET tare_weight=? WHERE item_id='11N'", (100,))
invalid("UPDATE warehouse_item SET measured_amount=? WHERE item_id='amp'", (10,))
db.execute("INSERT INTO warehouse_counterparty VALUES (?, ?, ?)", ("a", "supplier", "Контрагент"))
sql = "INSERT INTO warehouse_purchase_history VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
def record(kind, source, effective, recorded, price):
    db.execute(sql, ("a", "11N", kind, source, effective, recorded, price, "шт.", "supplier"))
record("created", "1", "2020-01-01", "2020-01-01 10:00:00", 1000)
record("supplier-linked", "2", "2020-02-01", "2020-02-01 10:00:00", 1050)
record("supplier-price-changed", "3", "2020-03-01", "2020-03-01 10:00:00", 1100)
record("price-list-imported", "4", "2020-04-01", "2020-04-01 10:00:00", 1150)
record("price-list-changed", "5", "2020-05-01", "2020-05-01 10:00:00", 1200)
record("price-list-imported", "6", "2012-01-01", "2020-06-01 10:00:00", 500)
record("price-list-imported", "7", "9999-01-01", "2020-06-01 10:00:00", 1300)
assert [r[0] for r in db.execute("SELECT source_id FROM warehouse_purchase_history ORDER BY effective_from")] == ["6", "1", "2", "3", "4", "5", "7"]
assert db.execute("SELECT purchase_price FROM warehouse_purchase_history WHERE tenant_id='a' AND item_id='11N' AND effective_from<=CURRENT_DATE ORDER BY effective_from DESC,recorded_at DESC LIMIT 1").fetchone() == (1200,)
assert db.execute("SELECT purchase_price FROM warehouse_purchase_history WHERE tenant_id='a' AND item_id='11N' AND effective_from<='2012-12-31' ORDER BY effective_from DESC,recorded_at DESC LIMIT 1").fetchone() == (500,)
invalid(sql, ("a", "11N", "created", "1", "2020-01-01", "2020-01-01 10:00:00", 1000, "шт.", "supplier"))
invalid(sql, ("b", "11N", "created", "1", "2020-01-01", "2020-01-01 10:00:00", 1000, "шт.", "supplier"))
print("PASS: clean columns, physical constraints, one history, as-of projection, source uniqueness, tenant isolation")
