import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PoolClient } from "pg";
import type { Principal } from "../artifacts/api-server/src/lib/auth";
import { AccessError } from "../artifacts/api-server/src/lib/administration";

describe.skipIf(process.env.RUN_DATABASE_TESTS !== "1")(
  "scorecard persistence and access on an isolated database",
  () => {
    let client: PoolClient;
    let db: typeof import("../lib/db/src/index");
    let repo: typeof import("../artifacts/api-server/src/lib/scorecards");
    let admin: Principal;
    let staff: Principal;
    let serviceId: string;
    const rlsTestRole = `scorecard_reader_${randomUUID().replaceAll("-", "")}`;

    const definition = {
      evidenceMode: "manual",
      sections: [
        {
          id: "service",
          title: "Service",
          questions: [
            {
              id: "clarity",
              prompt: "How clear was the message?",
              responseType: "scale",
              required: true,
              missingPolicy: "exclude",
              weight: 1,
              minimum: 0,
              maximum: 4,
              choices: [],
            },
          ],
        },
      ],
    };
    const sheetDefinition = { ...definition, evidenceMode: "sheet" };

    beforeAll(async () => {
      db = await import("../lib/db/src/index");
      client = await db.pool.connect();
      await client.query(`CREATE ROLE "${rlsTestRole}" NOLOGIN NOSUPERUSER NOBYPASSRLS`);
      await client.query(`GRANT SELECT ON scorecard_responses TO "${rlsTestRole}"`);
      await client.query(`GRANT SELECT ON scorecard_history TO "${rlsTestRole}"`);
      await client.query(`GRANT SELECT ON scorecard_history_responses TO "${rlsTestRole}"`);
      vi.spyOn(db.pool, "connect").mockImplementation(
        async () =>
          ({
            query: async (sql: string, values?: unknown[]) => {
              if (sql === "BEGIN") return client.query("SAVEPOINT scorecard_operation");
              if (sql === "COMMIT") return client.query("RELEASE SAVEPOINT scorecard_operation");
              if (sql === "ROLLBACK") {
                await client.query("ROLLBACK TO SAVEPOINT scorecard_operation");
                return client.query("RELEASE SAVEPOINT scorecard_operation");
              }
              return client.query(sql, values);
            },
            release() {},
          }) as never,
      );
      repo = await import("../artifacts/api-server/src/lib/scorecards");
    });

    beforeEach(async () => {
      await client.query("BEGIN");
      await client.query("SELECT set_config('np.role','admin',true)");
      const actor = async (role: "staff" | "admin") => {
        const id = randomUUID();
        const email = `${id}@example.invalid`;
        await client.query(
          "INSERT INTO users(id,provider,auth_subject,email,role) VALUES($1,'replit',$2,$3,$4)",
          [id, id, email, role],
        );
        return {
          userId: id,
          role,
          identity: {
            subject: id,
            provider: "replit" as const,
            verifiedEmail: email,
          },
        };
      };
      admin = await actor("admin");
      staff = await actor("staff");
      const ministryId = randomUUID();
      await client.query(
        "INSERT INTO ministries(id,code,name) VALUES($1,'insideout','InsideOut')",
        [ministryId],
      );
      serviceId = randomUUID();
      await client.query(
        `INSERT INTO service_occurrences(id,ministry_id,service_date,start_at,timezone)
         VALUES($1,$2,'2026-11-15','2026-11-15T18:00:00Z','America/Chicago')`,
        [serviceId, ministryId],
      );
    });

    afterEach(async () => {
      await client.query("ROLLBACK");
    });

    afterAll(async () => {
      vi.restoreAllMocks();
      if (client) {
        await client.query(`REVOKE SELECT ON scorecard_responses FROM "${rlsTestRole}"`);
        await client.query(`REVOKE SELECT ON scorecard_history FROM "${rlsTestRole}"`);
        await client.query(`REVOKE SELECT ON scorecard_history_responses FROM "${rlsTestRole}"`);
        await client.query(`DROP ROLE "${rlsTestRole}"`);
      }
      client?.release();
      await db?.pool.end();
    });

    it("publishes immutable versions, keeps source revisions, and returns only safe summaries", async () => {
      const template = await repo.createScorecardTemplate(admin, {
        ministry: "insideout",
        name: "Synthetic manual review",
        definition,
      });
      const versionId = template.versions[0]!.id;
      const published = await repo.publishScorecardVersion(admin, versionId, {
        effectiveFrom: "2026-01-01",
        publishNote: "Approved manual rubric for test fixture",
      });
      expect(published.status).toBe("published");
      await expect(
        repo.updateScorecardVersion(admin, versionId, { definition }),
      ).rejects.toMatchObject({
        status: 409,
      });
      const sheetTemplate = await repo.createScorecardTemplate(admin, {
        ministry: "insideout",
        name: "Synthetic aggregate review",
        definition: sheetDefinition,
      });
      const sheetVersionId = sheetTemplate.versions[0]!.id;
      await repo.publishScorecardVersion(admin, sheetVersionId, {
        effectiveFrom: "2026-01-01",
        publishNote: "Approved aggregate rubric for test fixture",
      });

      const firstManual = await repo.createManualScorecardResponse(staff, {
        templateVersionId: versionId,
        occurrenceId: serviceId,
        answers: [{ questionId: "clarity", value: 4 }],
      });
      const oldSheet = await repo.importScorecardSheet(admin, {
        templateVersionId: sheetVersionId,
        occurrenceId: serviceId,
        sourceName: "scorecard-export.csv",
        sourceHash: "a".repeat(64),
        responseCount: 3,
        answers: [
          {
            questionId: "clarity",
            distribution: [
              { value: 2, count: 1, sourceRef: "row:2" },
              { value: 4, count: 1, sourceRef: "row:3" },
            ],
          },
        ],
      });
      const correctedSheet = await repo.importScorecardSheet(admin, {
        templateVersionId: sheetVersionId,
        occurrenceId: serviceId,
        supersedesId: oldSheet.id,
        sourceName: "scorecard-export-corrected.csv",
        sourceHash: "b".repeat(64),
        responseCount: 3,
        answers: [
          {
            questionId: "clarity",
            distribution: [
              { value: 1, count: 2, sourceRef: "row:2" },
              { value: 2, count: 1, sourceRef: "row:3" },
            ],
          },
        ],
      });
      expect(correctedSheet.supersedesId).toBe(oldSheet.id);

      const correctedManual = await repo.createManualScorecardResponse(staff, {
        templateVersionId: versionId,
        occurrenceId: serviceId,
        supersedesId: firstManual.id,
        answers: [{ questionId: "clarity", value: 0 }],
      });
      expect(correctedManual.supersedesId).toBe(firstManual.id);

      const workspace = await repo.readScorecards(staff, "insideout");
      expect(workspace.occurrences).toHaveLength(1);
      expect(workspace.occurrences[0]).toMatchObject({
        id: serviceId,
        serviceDate: "2026-11-15",
        planExternalId: null,
      });
      expect(workspace.occurrences[0].templates).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            versionId,
            responseCount: 1,
            score: 0,
            quality: "complete",
            questions: [
              expect.objectContaining({ questionId: "clarity", responses: 1, average: 0 }),
            ],
            myResponse: expect.objectContaining({
              id: correctedManual.id,
              answers: [{ questionId: "clarity", value: 0 }],
            }),
          }),
          expect.objectContaining({
            versionId: sheetVersionId,
            responseCount: 3,
            score: 1.33,
            quality: "complete",
            questions: [
              expect.objectContaining({ questionId: "clarity", responses: 3, average: 1.33 }),
            ],
            myResponse: null,
          }),
        ]),
      );
      expect(workspace.trends).toHaveLength(2);
      expect(
        workspace.trends.find((trend) => trend.versionId === sheetVersionId)?.points[0],
      ).toMatchObject({
        occurrenceId: serviceId,
        average: 1.33,
        responseCount: 3,
        quality: "complete",
      });

      await client.query(
        "SELECT set_config('np.role','staff',true),set_config('np.user_id',$1,true)",
        [staff.userId],
      );
      await client.query(`SET LOCAL ROLE "${rlsTestRole}"`);
      const ownRows = await client.query(
        'SELECT id,source_kind AS "sourceKind" FROM scorecard_responses ORDER BY id',
      );
      expect(ownRows.rows).toHaveLength(2);
      expect(ownRows.rows.every((row) => row.sourceKind === "manual")).toBe(true);
      await client.query("RESET ROLE");
      await client.query("SELECT set_config('np.role','admin',true)");

      const adminWorkspace = await repo.adminScorecardWorkspace(admin);
      expect(
        adminWorkspace.templates.find((item) => item.id === template.id)?.versions[0],
      ).toMatchObject({
        id: versionId,
        status: "published",
        publishNote: "Approved manual rubric for test fixture",
      });
      expect(adminWorkspace.recentSources).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: correctedSheet.id,
            sourceHash: "b".repeat(64),
            responseCount: 3,
            sourceRefs: expect.arrayContaining(["row:2", "row:3"]),
          }),
        ]),
      );
      expect(adminWorkspace.auditEvents.map((event) => event.action)).toEqual(
        expect.arrayContaining([
          "scorecard.template.created",
          "scorecard.template.published",
          "scorecard.sheet.imported",
          "scorecard.sheet.corrected",
          "scorecard.response.created",
          "scorecard.response.corrected",
        ]),
      );

      await client.query("SAVEPOINT scorecard_immutable_probe");
      await expect(
        client.query("UPDATE scorecard_template_versions SET publish_note='edited' WHERE id=$1", [
          versionId,
        ]),
      ).rejects.toThrow(/immutable/);
      await client.query("ROLLBACK TO SAVEPOINT scorecard_immutable_probe");
      await client.query("RELEASE SAVEPOINT scorecard_immutable_probe");
      await client.query("SAVEPOINT scorecard_mode_probe");
      await expect(
        client.query(
          `INSERT INTO scorecard_responses
            (template_version_id,occurrence_id,source_kind,response_count,answers,submitted_by)
           VALUES($1,$2,'manual',1,'[]'::jsonb,$3)`,
          [sheetVersionId, serviceId, admin.userId],
        ),
      ).rejects.toThrow(/does not match its version evidence mode/);
      await client.query("ROLLBACK TO SAVEPOINT scorecard_mode_probe");
      await client.query("RELEASE SAVEPOINT scorecard_mode_probe");
      await expect(
        repo.createManualScorecardResponse(staff, {
          templateVersionId: sheetVersionId,
          occurrenceId: serviceId,
          answers: [{ questionId: "clarity", value: 2 }],
        }),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        repo.createManualScorecardResponse(staff, {
          templateVersionId: versionId,
          occurrenceId: serviceId,
          supersedesId: firstManual.id,
          answers: [{ questionId: "clarity", value: 2 }],
        }),
      ).rejects.toBeInstanceOf(AccessError);
    });

    it("imports Sunday history by audience without linking operational attendance", async () => {
      await client.query(
        "INSERT INTO ministries(code,name) VALUES('service-programming','Service Programming') ON CONFLICT(code) DO NOTHING",
      );
      const template = await repo.createScorecardTemplate(admin, {
        ministry: "service-programming",
        name: "SPD weekly survey history",
        definition: {
          evidenceMode: "sheet",
          sections: [
            {
              id: "experience",
              title: "Experience",
              questions: [
                {
                  id: "welcome",
                  prompt: "Welcome",
                  responseType: "scale",
                  required: false,
                  missingPolicy: "exclude",
                  weight: null,
                  minimum: 1,
                  maximum: 4,
                  choices: [],
                  rubric: [
                    { value: 1, label: "Negative", description: "The welcome was not effective." },
                    { value: 2, label: "Okay", description: "The welcome met basic expectations." },
                    { value: 3, label: "Positive", description: "The welcome was engaging." },
                    { value: 4, label: "Wow", description: "The welcome was exceptional." },
                  ],
                },
              ],
            },
          ],
        },
      });
      const versionId = template.versions[0]!.id;
      await repo.publishScorecardVersion(admin, versionId, {
        effectiveFrom: "2025-11-02",
        publishNote: "Test only",
      });
      const historyImport = {
        templateVersionId: versionId,
        sourceName: "weekly-evaluation.xlsx",
        sourceHash: "c".repeat(64),
        batches: [
          {
            serviceDate: "2026-11-15",
            audienceGroup: "online",
            responseCount: 1,
            sourceRows: ["row:2"],
            answers: [{ questionId: "welcome", distribution: [{ value: 3.3, count: 1 }] }],
          },
          {
            serviceDate: "2026-11-15",
            audienceGroup: "second_service",
            responseCount: 2,
            sourceRows: ["row:3", "row:4"],
            answers: [{ questionId: "welcome", distribution: [{ value: 2, count: 1 }, { value: 3.5, count: 1 }] }],
          },
        ],
      };
      const imported = await repo.importScorecardHistory(admin, historyImport);
      expect(imported).toMatchObject({ importedGroups: 2, totalResponses: 3, importedResponseDetails: 0 });

      const workspace = await repo.readScorecards(staff, "service-programming");
      expect(workspace.occurrences).toHaveLength(0);
      expect(workspace.historical).toHaveLength(2);
      expect(workspace.historical).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            serviceDate: "2026-11-15",
            audienceGroup: "online",
            responseCount: 1,
            questions: [expect.objectContaining({ questionId: "welcome", average: 3.3, responses: 1 })],
          }),
          expect.objectContaining({
            serviceDate: "2026-11-15",
            audienceGroup: "second_service",
            responseCount: 2,
            questions: [expect.objectContaining({ questionId: "welcome", average: 2.75, responses: 2 })],
          }),
        ]),
      );
      expect(JSON.stringify(workspace.historical)).not.toMatch(/comment|sourceRef|submittedAtLocal/);

      const responseImport = {
        ...historyImport,
        responses: [
          {
            serviceDate: "2026-11-15",
            audienceGroup: "online",
            sourceRef: "row:2",
            submittedAtLocal: "2026-11-16T12:00:00",
            answers: [{ questionId: "welcome", value: 3.3 }],
            comment: "Clear experience",
          },
          {
            serviceDate: "2026-11-15",
            audienceGroup: "second_service",
            sourceRef: "row:3",
            submittedAtLocal: "2026-11-17T12:00:00",
            answers: [{ questionId: "welcome", value: 2 }],
            comment: null,
          },
          {
            serviceDate: "2026-11-15",
            audienceGroup: "second_service",
            sourceRef: "row:4",
            submittedAtLocal: "2026-11-15T12:00:00",
            answers: [{ questionId: "welcome", value: 3.5 }],
            comment: "Good music",
          },
        ],
      };
      const enriched = await repo.importScorecardHistory(admin, responseImport);
      expect(enriched).toMatchObject({ importedGroups: 0, totalResponses: 3, importedResponseDetails: 3 });
      const details = await repo.readScorecardHistoryDetails(admin, "service-programming", "2026-11-15");
      expect(details.responses).toHaveLength(3);
      expect(details.responses).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            audienceLabel: "Online",
            submittedAtLocal: "2026-11-16T12:00:00",
            comment: "Clear experience",
          }),
          expect.objectContaining({
            audienceLabel: "2nd Service · In Person",
            submittedAtLocal: "2026-11-17T12:00:00",
            comment: null,
          }),
        ]),
      );
      await expect(
        repo.importScorecardHistory(admin, responseImport),
      ).rejects.toMatchObject({ status: 409 });

      await client.query(
        "SELECT set_config('np.role','staff',true),set_config('np.user_id',$1,true)",
        [staff.userId],
      );
      await client.query(`SET LOCAL ROLE "${rlsTestRole}"`);
      const protectedRows = await client.query("SELECT id FROM scorecard_history");
      expect(protectedRows.rows).toHaveLength(0);
      const protectedDetails = await client.query("SELECT id FROM scorecard_history_responses");
      expect(protectedDetails.rows).toHaveLength(0);
      await client.query("RESET ROLE");
      await client.query("SELECT set_config('np.role','admin',true)");

      const adminWorkspace = await repo.adminScorecardWorkspace(admin);
      expect(adminWorkspace.recentSources).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            sourceKind: "weekly_history",
            serviceDate: "2026-11-15",
            audienceGroup: "online",
            responseCount: 1,
            sourceHash: "c".repeat(64),
          }),
        ]),
      );
    });
  },
);
