"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const table of [
        "oauth_authentications",
        "oauth_authorization_codes",
      ]) {
        await queryInterface.addColumn(
          table,
          "resourceAccess",
          { type: Sequelize.JSONB, allowNull: true },
          { transaction }
        );
      }
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const table of [
        "oauth_authentications",
        "oauth_authorization_codes",
      ]) {
        await queryInterface.removeColumn(table, "resourceAccess", {
          transaction,
        });
      }
    });
  },
};
