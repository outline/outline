"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      "ALTER TYPE enum_search_queries_source ADD VALUE IF NOT EXISTS 'discord'"
    );
  },

  async down() {
    // PostgreSQL does not support removing enum values.
    throw new Error("Cannot rollback adding enum value to PostgreSQL");
  },
};
