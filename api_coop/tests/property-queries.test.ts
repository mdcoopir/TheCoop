import "./helpers/setup-env.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { db } from "../src/db/index.js";
import {
  properties,
  propertyCalendarBlocks,
  propertyPhotos,
} from "../src/db/schema.js";

describe("correlated property subqueries", () => {
  it('table-qualifies "properties"."id" in cover photo and availability subqueries', () => {
    const query = db
      .select({
        id: properties.id,
        coverPhotoUrl: sql<string | null>`(
          SELECT pp.storage_url FROM ${propertyPhotos} pp
          WHERE pp.property_id = ${properties}."id"
          ORDER BY pp.is_cover DESC, pp.display_order ASC
          LIMIT 1
        )`,
      })
      .from(properties)
      .where(
        sql`NOT EXISTS (
          SELECT 1 FROM ${propertyCalendarBlocks} pcb
          WHERE pcb.property_id = ${properties}."id"
            AND pcb.blocked_dates && '[2027-07-01,2027-07-05)'::daterange
        )`
      )
      .toSQL();

    assert.match(query.sql, /pp\.property_id = "properties"\."id"/);
    assert.match(query.sql, /pcb\.property_id = "properties"\."id"/);
  });
});
