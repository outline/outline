"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    // The expression must match the SQL Sequelize emits for
    // `sourceMetadata: { externalId }` or the planner will not use it.
    await queryInterface.sequelize.query(
      `CREATE INDEX CONCURRENTLY IF NOT EXISTS "documents_team_id_source_external_id" ON "documents" ("teamId", ("sourceMetadata"#>>'{externalId}')) WHERE ("sourceMetadata"#>>'{externalId}') IS NOT NULL;`
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      'DROP INDEX CONCURRENTLY IF EXISTS "documents_team_id_source_external_id";'
    );
  },
};
