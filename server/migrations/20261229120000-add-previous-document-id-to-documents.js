"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // No foreign key, a sibling that no longer exists is ignored when read.
    await queryInterface.addColumn("documents", "previousDocumentId", {
      type: Sequelize.UUID,
      allowNull: true,
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("documents", "previousDocumentId");
  },
};
