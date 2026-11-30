"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.removeColumn(
      "collections",
      "maintainerApprovalRequired"
    );
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.addColumn(
      "collections",
      "maintainerApprovalRequired",
      {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      }
    );
  },
};
