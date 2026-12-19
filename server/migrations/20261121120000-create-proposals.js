"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    return queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "proposals",
        {
          id: {
            type: Sequelize.UUID,
            allowNull: false,
            defaultValue: Sequelize.UUIDV4,
            primaryKey: true,
          },
          teamId: {
            type: Sequelize.UUID,
            allowNull: false,
            references: {
              model: "teams",
              key: "id",
            },
            onDelete: "CASCADE",
          },
          documentId: {
            type: Sequelize.UUID,
            allowNull: false,
            references: {
              model: "documents",
              key: "id",
            },
            onDelete: "CASCADE",
          },
          authorId: {
            type: Sequelize.UUID,
            allowNull: false,
            references: {
              model: "users",
              key: "id",
            },
            onDelete: "CASCADE",
          },
          sessionId: {
            type: Sequelize.STRING,
            allowNull: false,
          },
          title: {
            type: Sequelize.STRING,
            allowNull: false,
          },
          rationale: {
            type: Sequelize.TEXT,
            allowNull: true,
          },
          yjsClientId: {
            type: Sequelize.BIGINT,
            allowNull: false,
          },
          editorVersion: {
            type: Sequelize.STRING,
            allowNull: true,
          },
          sourceMetadata: {
            type: Sequelize.JSONB,
            allowNull: true,
          },
          createdAt: {
            type: Sequelize.DATE,
            allowNull: false,
          },
          updatedAt: {
            type: Sequelize.DATE,
            allowNull: false,
          },
          deletedAt: {
            type: Sequelize.DATE,
            allowNull: true,
          },
        },
        { transaction }
      );

      await queryInterface.addIndex(
        "proposals",
        ["documentId", "authorId", "sessionId"],
        {
          unique: true,
          where: { deletedAt: null },
          transaction,
        }
      );

      await queryInterface.createTable(
        "proposal_patches",
        {
          id: {
            type: Sequelize.UUID,
            allowNull: false,
            defaultValue: Sequelize.UUIDV4,
            primaryKey: true,
          },
          teamId: {
            type: Sequelize.UUID,
            allowNull: false,
            references: {
              model: "teams",
              key: "id",
            },
            onDelete: "CASCADE",
          },
          documentId: {
            type: Sequelize.UUID,
            allowNull: false,
            references: {
              model: "documents",
              key: "id",
            },
            onDelete: "CASCADE",
          },
          proposalId: {
            type: Sequelize.UUID,
            allowNull: false,
            references: {
              model: "proposals",
              key: "id",
            },
            onDelete: "CASCADE",
          },
          userId: {
            type: Sequelize.UUID,
            allowNull: false,
            references: {
              model: "users",
              key: "id",
            },
            onDelete: "CASCADE",
          },
          sequence: {
            type: Sequelize.INTEGER,
            allowNull: false,
          },
          updateData: {
            type: Sequelize.BLOB,
            allowNull: false,
          },
          status: {
            type: Sequelize.ENUM("pending", "accepted", "rejected", "stale"),
            allowNull: false,
            defaultValue: "pending",
          },
          resolvedById: {
            type: Sequelize.UUID,
            allowNull: true,
            references: {
              model: "users",
              key: "id",
            },
            onDelete: "SET NULL",
          },
          resolvedAt: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          createdAt: {
            type: Sequelize.DATE,
            allowNull: false,
          },
          updatedAt: {
            type: Sequelize.DATE,
            allowNull: false,
          },
          deletedAt: {
            type: Sequelize.DATE,
            allowNull: true,
          },
        },
        { transaction }
      );

      await queryInterface.addIndex(
        "proposal_patches",
        ["proposalId", "sequence"],
        {
          unique: true,
          transaction,
        }
      );

      await queryInterface.addIndex(
        "proposal_patches",
        ["documentId", "status"],
        { transaction }
      );
    });
  },

  async down(queryInterface) {
    return queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable("proposal_patches", { transaction });
      await queryInterface.dropTable("proposals", { transaction });
      await queryInterface.sequelize.query(
        'DROP TYPE IF EXISTS "enum_proposal_patches_status";',
        { transaction }
      );
    });
  },
};
