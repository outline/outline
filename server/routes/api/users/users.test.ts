import { faker } from "@faker-js/faker";
import { EmailDisplay, Plan, TeamPreference, UserRole } from "@shared/types";
import ConfirmUpdateEmail from "@server/emails/templates/ConfirmUpdateEmail";
import SignoutAllUsersTask from "@server/queues/tasks/SignoutAllUsersTask";
import { Event, GroupUser, Team, TeamDomain } from "@server/models";
import {
  buildTeam,
  buildAdmin,
  buildApiKey,
  buildUser,
  buildInvite,
  buildViewer,
  buildGroup,
  buildGroupUser,
} from "@server/test/factories";
import { getTestServer } from "@server/test/support";

const server = getTestServer();

beforeAll(() => {
  vi.useFakeTimers().setSystemTime(new Date("2018-01-02T00:00:00.000Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

describe("#users.list", () => {
  it("should return users whose emails match the query", async () => {
    const user = await buildUser({
      name: "John Doe",
      email: "john.doe@example.com",
    });

    const res = await server.post("/api/users.list", user, {
      body: {
        query: "john.doe@e",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toEqual(user.id);
  });

  it("should return the inviting user for admins", async () => {
    const admin = await buildAdmin();
    const invite = await buildInvite({ teamId: admin.teamId });

    const res = await server.post("/api/users.list", admin, {
      body: { filter: "all" },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);

    const invited = body.data.find(
      (item: { id: string }) => item.id === invite.id
    );
    expect(invited.invitedBy.id).toEqual(invite.invitedById);
  });

  it("should not return the inviting user for non-admins", async () => {
    const invite = await buildInvite();
    const user = await buildUser({ teamId: invite.teamId });

    const res = await server.post("/api/users.list", user, {
      body: { filter: "all" },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);

    const invited = body.data.find(
      (item: { id: string }) => item.id === invite.id
    );
    expect(invited.invitedBy).toEqual(undefined);
  });

  it("should treat LIKE wildcards in the query as literal characters", async () => {
    const user = await buildUser({
      name: "Underscore",
      email: "a_b@example.com",
    });
    // must not be matched by the "_" in the query
    await buildUser({
      name: "Wildcard",
      email: "axb@example.com",
      teamId: user.teamId,
    });

    const res = await server.post("/api/users.list", user, {
      body: {
        query: "a_b@example.com",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toEqual(user.id);
  });

  it("should allow filtering by user name", async () => {
    const user = await buildUser({
      name: "Tèster",
    });
    // suspended user should not be returned
    await buildUser({
      name: "Tester",
      teamId: user.teamId,
      suspendedAt: new Date(),
    });
    const res = await server.post("/api/users.list", user, {
      body: {
        query: "test",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(1);
    expect(body.data[0].id).toEqual(user.id);
  });

  it("should allow filtering by role", async () => {
    const user = await buildUser({
      name: "Tester",
    });
    const admin = await buildAdmin({
      name: "Admin",
      teamId: user.teamId,
    });
    const res = await server.post("/api/users.list", user, {
      body: {
        role: UserRole.Admin,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(1);
    expect(body.data[0].id).toEqual(admin.id);
  });

  it("should allow filtering to suspended users", async () => {
    const admin = await buildAdmin();
    await buildUser({
      name: "Tester",
      teamId: admin.teamId,
      suspendedAt: new Date(),
    });
    const res = await server.post("/api/users.list", admin, {
      body: {
        query: "test",
        filter: "suspended",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(1);
  });

  it("should not allow members to view suspended users", async () => {
    const user = await buildUser();
    await buildUser({
      name: "Tester",
      teamId: user.teamId,
      suspendedAt: new Date(),
    });
    const res = await server.post("/api/users.list", user, {
      body: {
        query: "test",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(0);
  });

  it("should allow filtering to active", async () => {
    const user = await buildUser({
      name: "Tester",
    });
    await buildInvite({
      name: "Tester",
      teamId: user.teamId,
    });
    const res = await server.post("/api/users.list", user, {
      body: {
        query: "test",
        filter: "active",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(1);
  });

  it("should allow filtering to invited", async () => {
    const user = await buildUser({
      name: "Tester",
    });
    await buildUser({
      name: "Tester",
      teamId: user.teamId,
      lastActiveAt: null,
    });
    const res = await server.post("/api/users.list", user, {
      body: {
        query: "test",
        filter: "invited",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(1);
  });

  it("should return teams paginated user list", async () => {
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    await buildUser({ teamId: team.id });

    const res = await server.post("/api/users.list", admin, {
      body: {
        sort: "createdAt",
        direction: "DESC",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(2);
  });

  it("should allow filtering by id", async () => {
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    const user = await buildUser({ teamId: team.id });

    const res = await server.post("/api/users.list", admin, {
      body: {
        ids: [user.id],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(1);
    expect(body.data[0].id).toEqual(user.id);
  });

  it("should allow filtering by email", async () => {
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    const user = await buildUser({ teamId: team.id });

    const res = await server.post("/api/users.list", admin, {
      body: {
        emails: [user.email],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(1);
    expect(body.data[0].id).toEqual(user.id);
  });

  it("should allow filtering by email case-insensitively", async () => {
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    const user = await buildUser({ teamId: team.id });

    // Test with uppercase email
    const res = await server.post("/api/users.list", admin, {
      body: {
        emails: [user.email!.toUpperCase()],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(1);
    expect(body.data[0].id).toEqual(user.id);

    // Test with mixed case email
    const mixedCaseEmail = user
      .email!.split("@")
      .map((part, index) =>
        index === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part
      )
      .join("@");

    const res2 = await server.post("/api/users.list", admin, {
      body: {
        emails: [mixedCaseEmail],
      },
    });
    const body2 = await res2.json();
    expect(res2.status).toEqual(200);
    expect(body2.data.length).toEqual(1);
    expect(body2.data[0].id).toEqual(user.id);
  });

  it("should not allow guests to list users", async () => {
    const team = await buildTeam();
    await buildUser({ teamId: team.id });
    const guest = await buildUser({ teamId: team.id, role: UserRole.Guest });
    const res = await server.post("/api/users.list", guest);
    expect(res.status).toEqual(403);
  });

  it("should restrict viewer from viewing other user's email", async () => {
    const team = await buildTeam();
    await buildUser({ teamId: team.id });
    const viewer = await buildUser({ teamId: team.id, role: UserRole.Viewer });
    const res = await server.post("/api/users.list", viewer);
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(2);
    const actor = body.data.find((u: { id: string }) => u.id === viewer.id);
    const other = body.data.find((u: { id: string }) => u.id !== viewer.id);
    expect(other.email).toEqual(undefined);
    expect(actor.email).toEqual(viewer.email);
  });

  it("should allow member to view other user's email", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const member = await buildUser({ teamId: team.id, role: UserRole.Member });
    const res = await server.post("/api/users.list", member);
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(2);
    const actor = body.data.find((u: { id: string }) => u.id === member.id);
    const other = body.data.find((u: { id: string }) => u.id !== member.id);
    expect(other.email).toEqual(user.email);
    expect(actor.email).toEqual(member.email);
  });

  it("should restrict viewer from viewing other user's details", async () => {
    const team = await buildTeam();
    await buildUser({ teamId: team.id });
    const viewer = await buildUser({ teamId: team.id, role: UserRole.Viewer });
    const res = await server.post("/api/users.list", viewer);
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(2);
    const actor = body.data.find((u: { id: string }) => u.id === viewer.id);
    const other = body.data.find((u: { id: string }) => u.id !== viewer.id);
    expect(other.language).toEqual(undefined);
    expect(other.preferences).toEqual(undefined);
    expect(other.notificationSettings).toEqual(undefined);
    expect(actor.language).toEqual(viewer.language);
    expect(actor.preferences).toEqual(viewer.preferences);
    expect(actor.notificationSettings).toEqual(viewer.notificationSettings);
  });

  it("should restrict member from viewing other user's details", async () => {
    const team = await buildTeam();
    await buildUser({ teamId: team.id });
    const member = await buildUser({ teamId: team.id, role: UserRole.Member });
    const res = await server.post("/api/users.list", member);
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(2);
    const actor = body.data.find((u: { id: string }) => u.id === member.id);
    const other = body.data.find((u: { id: string }) => u.id !== member.id);
    expect(other.language).toEqual(undefined);
    expect(other.preferences).toEqual(undefined);
    expect(other.notificationSettings).toEqual(undefined);
    expect(actor.language).toEqual(member.language);
    expect(actor.preferences).toEqual(member.preferences);
    expect(actor.notificationSettings).toEqual(member.notificationSettings);
  });

  it("should allow admin to view other user's details", async () => {
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    const user = await buildUser({ teamId: team.id });
    const res = await server.post("/api/users.list", admin);
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(2);
    const actor = body.data.find((u: { id: string }) => u.id === admin.id);
    const other = body.data.find((u: { id: string }) => u.id !== admin.id);
    expect(other.language).toEqual(user.language);
    expect(other.preferences).toEqual(user.preferences);
    expect(other.notificationSettings).toEqual(user.notificationSettings);
    expect(actor.language).toEqual(admin.language);
    expect(actor.preferences).toEqual(admin.preferences);
    expect(actor.notificationSettings).toEqual(admin.notificationSettings);
  });
});

describe("#users.list filters", () => {
  it("should filter by role", async () => {
    const user = await buildUser({ name: "Tester" });
    const admin = await buildAdmin({ name: "Admin", teamId: user.teamId });

    const res = await server.post("/api/users.list", user, {
      body: {
        filters: [{ field: "role", operator: "eq", value: UserRole.Admin }],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toEqual(admin.id);
  });

  it("should filter by multiple roles", async () => {
    const admin = await buildAdmin();
    const viewer = await buildViewer({ teamId: admin.teamId });
    await buildUser({ teamId: admin.teamId });

    const res = await server.post("/api/users.list", admin, {
      body: {
        filters: [
          {
            field: "role",
            operator: "in",
            value: [UserRole.Admin, UserRole.Viewer],
          },
        ],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.map((item: { id: string }) => item.id).sort()).toEqual(
      [admin.id, viewer.id].sort()
    );
  });

  it("should reject an unknown role value", async () => {
    const user = await buildUser();

    const res = await server.post("/api/users.list", user, {
      body: {
        filters: [{ field: "role", operator: "eq", value: "superuser" }],
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should reject a field that is not filterable", async () => {
    const user = await buildUser();

    const res = await server.post("/api/users.list", user, {
      body: {
        filters: [{ field: "jwtSecret", operator: "isNotNull" }],
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should filter by id", async () => {
    const admin = await buildAdmin();
    const user = await buildUser({ teamId: admin.teamId });

    const res = await server.post("/api/users.list", admin, {
      body: {
        filters: [{ field: "id", operator: "in", value: [user.id] }],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toEqual(user.id);
  });

  it("should filter by email", async () => {
    const admin = await buildAdmin();
    const user = await buildUser({ teamId: admin.teamId });

    const res = await server.post("/api/users.list", admin, {
      body: {
        filters: [{ field: "email", operator: "eq", value: user.email }],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toEqual(user.id);
  });

  it("should filter by name", async () => {
    const user = await buildUser({ name: "Tester" });
    await buildUser({ name: "Someone else", teamId: user.teamId });

    const res = await server.post("/api/users.list", user, {
      body: {
        filters: [{ field: "name", operator: "contains", value: "test" }],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toEqual(user.id);
  });

  it("should filter to invited users", async () => {
    const user = await buildUser({ name: "Tester" });
    const invite = await buildInvite({ name: "Tester", teamId: user.teamId });

    const res = await server.post("/api/users.list", user, {
      body: {
        filters: [{ field: "lastActiveAt", operator: "isNull" }],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toEqual(invite.id);
  });

  it("should exclude suspended users by default", async () => {
    const admin = await buildAdmin();
    await buildUser({
      teamId: admin.teamId,
      suspendedAt: new Date(),
    });

    const res = await server.post("/api/users.list", admin, {
      body: {
        filters: [{ field: "role", operator: "eq", value: UserRole.Member }],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(0);
  });

  it("should include suspended users when the filter references suspendedAt", async () => {
    const admin = await buildAdmin();
    const suspended = await buildUser({
      teamId: admin.teamId,
      suspendedAt: new Date(),
    });

    const res = await server.post("/api/users.list", admin, {
      body: {
        filters: [{ field: "suspendedAt", operator: "isNotNull" }],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toEqual(suspended.id);
  });

  it("should return every status when the filter matches either suspendedAt state", async () => {
    const admin = await buildAdmin();
    await buildUser({
      teamId: admin.teamId,
      suspendedAt: new Date(),
    });

    const res = await server.post("/api/users.list", admin, {
      body: {
        filters: [
          {
            operator: "OR",
            filters: [
              { field: "suspendedAt", operator: "isNull" },
              { field: "suspendedAt", operator: "isNotNull" },
            ],
          },
        ],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(2);
  });

  it("should not return suspended users to non-admins", async () => {
    const user = await buildUser();
    await buildUser({
      teamId: user.teamId,
      suspendedAt: new Date(),
    });

    const res = await server.post("/api/users.list", user, {
      body: {
        filters: [{ field: "suspendedAt", operator: "isNotNull" }],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(0);
  });

  it("should support groups of conditions", async () => {
    const admin = await buildAdmin({ name: "Tester" });
    const viewer = await buildViewer({ name: "Tester", teamId: admin.teamId });
    await buildUser({ name: "Tester", teamId: admin.teamId });

    const res = await server.post("/api/users.list", admin, {
      body: {
        filters: [
          { field: "name", operator: "eq", value: "Tester" },
          {
            operator: "OR",
            filters: [
              { field: "role", operator: "eq", value: UserRole.Admin },
              { field: "role", operator: "eq", value: UserRole.Viewer },
            ],
          },
        ],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.map((item: { id: string }) => item.id).sort()).toEqual(
      [admin.id, viewer.id].sort()
    );
  });

  it("should filter by date", async () => {
    const admin = await buildAdmin();
    await buildUser({
      teamId: admin.teamId,
      lastActiveAt: new Date("2010-01-01T00:00:00.000Z"),
    });

    const res = await server.post("/api/users.list", admin, {
      body: {
        filters: [
          { field: "lastActiveAt", operator: "gte", value: "2018-01-01" },
        ],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toEqual(admin.id);
  });

  it("should reject filters combined with deprecated parameters", async () => {
    const user = await buildUser();

    const res = await server.post("/api/users.list", user, {
      body: {
        role: UserRole.Admin,
        filters: [{ field: "role", operator: "eq", value: UserRole.Admin }],
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should allow filters combined with query", async () => {
    const admin = await buildAdmin({ name: "Tester" });
    await buildViewer({ name: "Tester", teamId: admin.teamId });

    const res = await server.post("/api/users.list", admin, {
      body: {
        query: "test",
        filters: [{ field: "role", operator: "eq", value: UserRole.Admin }],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toEqual(admin.id);
  });
});

describe("#users.list with emailDisplay none", () => {
  const buildTeamWithoutEmails = async () => {
    const team = await buildTeam();
    team.setPreference(TeamPreference.EmailDisplay, EmailDisplay.None);
    await team.save();
    return team;
  };

  it("should not match the query against other users' emails", async () => {
    const team = await buildTeamWithoutEmails();
    const member = await buildUser({ teamId: team.id });
    await buildUser({
      teamId: team.id,
      name: "Jane Doe",
      email: "secret.jane@example.com",
    });

    const res = await server.post("/api/users.list", member, {
      body: { query: "secret.jane" },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(0);
  });

  it("should match the query against names", async () => {
    const team = await buildTeamWithoutEmails();
    const member = await buildUser({ teamId: team.id, name: "John Smith" });
    const other = await buildUser({ teamId: team.id, name: "Jane Doe" });

    const res = await server.post("/api/users.list", member, {
      body: { query: "jane" },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toEqual(other.id);
  });

  it("should match the query against emails for admins", async () => {
    const team = await buildTeamWithoutEmails();
    const admin = await buildAdmin({ teamId: team.id });
    const other = await buildUser({
      teamId: team.id,
      email: "secret.jane@example.com",
    });

    const res = await server.post("/api/users.list", admin, {
      body: { query: "secret.jane" },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toEqual(other.id);
  });

  it("should not allow filtering by the emails param", async () => {
    const team = await buildTeamWithoutEmails();
    const member = await buildUser({ teamId: team.id });
    const other = await buildUser({ teamId: team.id });

    const res = await server.post("/api/users.list", member, {
      body: { emails: [other.email] },
    });
    expect(res.status).toEqual(403);
  });

  it("should not allow filtering by an email filter", async () => {
    const team = await buildTeamWithoutEmails();
    const member = await buildUser({ teamId: team.id });
    const other = await buildUser({ teamId: team.id });

    const res = await server.post("/api/users.list", member, {
      body: {
        filters: [
          {
            operator: "OR",
            filters: [
              { field: "name", operator: "eq", value: "nobody" },
              { field: "email", operator: "startsWith", value: other.email },
            ],
          },
        ],
      },
    });
    expect(res.status).toEqual(403);
  });

  it("should not allow sorting by email", async () => {
    const team = await buildTeamWithoutEmails();
    const member = await buildUser({ teamId: team.id });

    const res = await server.post("/api/users.list", member, {
      body: { sort: "email" },
    });
    expect(res.status).toEqual(403);
  });

  it("should not allow sorting by a column outside the allowlist", async () => {
    const viewer = await buildViewer();

    const res = await server.post("/api/users.list", viewer, {
      body: { sort: "lastActiveIp" },
    });
    expect(res.status).toEqual(400);
  });

  it("should allow admins to filter by email", async () => {
    const team = await buildTeamWithoutEmails();
    const admin = await buildAdmin({ teamId: team.id });
    const other = await buildUser({ teamId: team.id });

    const res = await server.post("/api/users.list", admin, {
      body: { emails: [other.email] },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toEqual(other.id);
  });
});

describe("#users.info", () => {
  it("should return current user with no id", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.info", user);
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.id).toEqual(user.id);
    expect(body.data.name).toEqual(user.name);
    expect(body.data.email).toEqual(user.email);
  });

  it("should return user with permission", async () => {
    const user = await buildUser();
    const another = await buildUser({
      teamId: user.teamId,
    });
    const res = await server.post("/api/users.info", user, {
      body: {
        id: another.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.id).toEqual(another.id);
    expect(body.data.name).toEqual(another.name);
    // no emails of other users
    expect(body.data.email).toEqual(undefined);
  });

  it("should now return user without permission", async () => {
    const user = await buildUser();
    const another = await buildUser();
    const res = await server.post("/api/users.info", user, {
      body: {
        id: another.id,
      },
    });
    expect(res.status).toEqual(403);
  });

  it("should require authentication", async () => {
    const res = await server.post("/api/users.info");
    expect(res.status).toEqual(401);
  });
});

describe("#users.invite", () => {
  it("should require the guests entitlement to invite guests", async () => {
    const user = await buildAdmin();
    const res = await server.post("/api/users.invite", user, {
      body: {
        invites: [{ email: "test@example.com", name: "Test", role: "guest" }],
      },
    });
    expect(res.status).toEqual(403);
  });

  it("should invite guests with the guests entitlement", async () => {
    const planSpy = vi
      .spyOn(Team.prototype, "plan", "get")
      .mockReturnValue(Plan.Business);
    onTestFinished(() => planSpy.mockRestore());
    const user = await buildAdmin();
    const res = await server.post("/api/users.invite", user, {
      body: {
        invites: [{ email: "test@example.com", name: "Test", role: "guest" }],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.users[0].role).toEqual(UserRole.Guest);
  });

  it("should return sent invites", async () => {
    const user = await buildAdmin();
    const res = await server.post("/api/users.invite", user, {
      body: {
        invites: [
          {
            email: "test@example.com",
            name: "Test",
            role: "member",
          },
        ],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.sent.length).toEqual(1);
  });

  it("should require invites to be an array", async () => {
    const admin = await buildAdmin();
    const res = await server.post("/api/users.invite", admin, {
      body: {
        invites: {
          email: "test@example.com",
          name: "Test",
          role: "member",
        },
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should allow members to invite members", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.invite", user, {
      body: {
        invites: [
          {
            email: "test@example.com",
            name: "Test",
            role: "member",
          },
        ],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.sent.length).toEqual(1);
  });

  it("should now allow viewers to invite", async () => {
    const user = await buildViewer();
    const res = await server.post("/api/users.invite", user, {
      body: {
        invites: [
          {
            email: "test@example.com",
            name: "Test",
            role: "member",
          },
        ],
      },
    });
    expect(res.status).toEqual(403);
  });

  it("should allow restricting invites to admin", async () => {
    const team = await buildTeam();
    team.setPreference(TeamPreference.MembersCanInvite, false);
    await team.save();

    const user = await buildUser({ teamId: team.id });
    const res = await server.post("/api/users.invite", user, {
      body: {
        invites: [
          {
            email: "test@example.com",
            name: "Test",
            role: "member",
          },
        ],
      },
    });
    expect(res.status).toEqual(403);
  });

  it("should not return emails the inviter cannot read", async () => {
    const team = await buildTeam();
    team.setPreference(TeamPreference.EmailDisplay, EmailDisplay.None);
    await team.save();

    const user = await buildUser({ teamId: team.id });
    const res = await server.post("/api/users.invite", user, {
      body: {
        invites: [
          {
            email: "test@example.com",
            name: "Test",
            role: "member",
          },
        ],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.users).toHaveLength(1);
    expect(body.data.users[0].email).toBeUndefined();
  });

  it("should invite user as an admin", async () => {
    const admin = await buildAdmin();
    const res = await server.post("/api/users.invite", admin, {
      body: {
        invites: [
          {
            email: "test@example.com",
            name: "Test",
            role: "admin",
          },
        ],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.sent.length).toEqual(1);
    expect(body.data.users[0].role).toEqual(UserRole.Admin);
  });

  it("should invite user as a viewer", async () => {
    const admin = await buildAdmin();
    const res = await server.post("/api/users.invite", admin, {
      body: {
        invites: [
          {
            email: "test@example.com",
            name: "Test",
            role: "viewer",
          },
        ],
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.sent.length).toEqual(1);
    expect(body.data.users[0].role).toEqual(UserRole.Viewer);
  });

  it("should limit number of invites", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.invite", user, {
      body: {
        invites: Array.from({ length: 21 }).fill({
          email: "test@example.com",
          name: "Test",
          role: "viewer",
        }),
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should require authentication", async () => {
    const res = await server.post("/api/users.invite");
    expect(res.status).toEqual(401);
  });
});

describe("#users.delete", () => {
  it("should not allow deleting last admin if many users", async () => {
    const user = await buildAdmin();
    await buildUser({
      teamId: user.teamId,
    });
    const res = await server.post("/api/users.delete", user);
    expect(res.status).toEqual(400);
  });

  it("should not allow deleting self when the only other admin is suspended", async () => {
    const admin = await buildAdmin();
    await buildAdmin({
      teamId: admin.teamId,
      suspendedById: admin.id,
      suspendedAt: new Date(),
    });
    const res = await server.post("/api/users.delete", admin, {
      body: {
        code: admin.deleteConfirmationCode,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toContain("Cannot delete account as only admin");
  });

  it("should require correct code when no id passed", async () => {
    const user = await buildAdmin();
    await buildUser({
      teamId: user.teamId,
    });
    const res = await server.post("/api/users.delete", user, {
      body: {
        code: "123",
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should allow deleting user account with correct code", async () => {
    const user = await buildUser();
    await buildUser({
      teamId: user.teamId,
    });
    const res = await server.post("/api/users.delete", user, {
      body: {
        code: user.deleteConfirmationCode,
      },
    });
    expect(res.status).toEqual(200);
  });

  it("should allow deleting user account as admin", async () => {
    const admin = await buildAdmin();
    const user = await buildUser({
      teamId: admin.teamId,
    });
    const res = await server.post("/api/users.delete", admin, {
      body: {
        id: user.id,
      },
    });
    expect(res.status).toEqual(200);
  });

  it("should require authentication", async () => {
    const res = await server.post("/api/users.delete");
    const body = await res.json();
    expect(res.status).toEqual(401);
    expect(body).toMatchSnapshot();
  });
});

describe("#users.update", () => {
  it("should update user profile information", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.update", user, {
      body: {
        name: "New name",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.name).toEqual("New name");
  });

  it("should allow admin to update other user's profile info", async () => {
    const admin = await buildAdmin();
    const user = await buildUser({
      teamId: admin.teamId,
    });
    const res = await server.post("/api/users.update", admin, {
      body: {
        id: user.id,
        name: "New name",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.name).toEqual("New name");
    expect(body.data.avatarUrl).toBe(user.avatarUrl);
  });

  it("should disallow non-admin to update other user's profile info", async () => {
    const actor = await buildUser();
    const user = await buildUser({
      teamId: actor.teamId,
    });
    const res = await server.post("/api/users.update", actor, {
      body: {
        id: user.id,
        name: "New name",
      },
    });
    expect(res.status).toEqual(403);
  });

  it("should fail upon sending invalid user preference", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.update", user, {
      body: {
        name: "New name",
        preferences: { invalidPreference: "invalidValue" },
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should fail upon sending invalid user preference value", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.update", user, {
      body: {
        name: "New name",
        preferences: { rememberLastPath: "invalidValue" },
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should update rememberLastPath user preference", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.update", user, {
      body: {
        name: "New name",
        preferences: {
          rememberLastPath: true,
        },
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.preferences.rememberLastPath).toBe(true);
  });

  it("should update sidebarSectionOrder user preference", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.update", user, {
      body: {
        preferences: {
          sidebarSectionOrder: ["collections", "starred", "shared"],
        },
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.preferences.sidebarSectionOrder).toEqual([
      "collections",
      "starred",
      "shared",
    ]);
  });

  it("should fail upon sending a preference value of the wrong type", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.update", user, {
      body: {
        preferences: {
          rememberLastPath: ["starred"],
        },
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should fail upon sending invalid sidebarSectionOrder user preference", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.update", user, {
      body: {
        preferences: {
          sidebarSectionOrder: ["invalidSection"],
        },
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should update user timezone", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.update", user, {
      body: {
        timezone: "Asia/Calcutta",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.timezone).toEqual("Asia/Calcutta");
  });

  it("should require authentication", async () => {
    const res = await server.post("/api/users.update");
    const body = await res.json();
    expect(res.status).toEqual(401);
    expect(body).toMatchSnapshot();
  });
});

describe("#users.updateEmail", () => {
  describe("post", () => {
    it("should trigger verification email", async () => {
      const spy = vi.spyOn(ConfirmUpdateEmail.prototype, "schedule");
      const user = await buildUser();
      const res = await server.post("/api/users.updateEmail", user, {
        body: {
          email: faker.internet.email(),
        },
      });
      const body = await res.json();

      expect(res.status).toEqual(200);
      expect(body.success).toEqual(true);
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
    });

    it("should fail if email not in allowed domains", async () => {
      const user = await buildUser();

      await TeamDomain.create({
        teamId: user.teamId,
        name: "getoutline.com",
        createdById: user.id,
      });

      const res = await server.post("/api/users.updateEmail", user, {
        body: {
          email: faker.internet.email(),
        },
      });
      const body = await res.json();
      expect(res.status).toEqual(400);
      expect(body).toMatchSnapshot();
    });

    it("should fail if email not unique in workspace", async () => {
      const user = await buildUser();
      const email = faker.internet.email().toLowerCase();
      await buildUser({ teamId: user.teamId, email });

      const res = await server.post("/api/users.updateEmail", user, {
        body: {
          email,
        },
      });
      const body = await res.json();
      expect(res.status).toEqual(400);
      expect(body).toMatchSnapshot();
    });

    it("should require authentication", async () => {
      const res = await server.post("/api/users.updateEmail");
      const body = await res.json();
      expect(res.status).toEqual(401);
      expect(body).toMatchSnapshot();
    });

    it("should not allow an API key", async () => {
      const spy = vi.spyOn(ConfirmUpdateEmail.prototype, "schedule");
      onTestFinished(() => spy.mockRestore());
      const user = await buildUser();
      const apiKey = await buildApiKey({ userId: user.id });
      const res = await server.post("/api/users.updateEmail", {
        headers: { authorization: `Bearer ${apiKey.value}` },
        body: {
          email: faker.internet.email(),
        },
      });

      const body = await res.json();

      expect(res.status).toEqual(403);
      expect(body.message).toEqual("Invalid authentication type");
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe("get", () => {
    it("should update email", async () => {
      const user = await buildUser();
      const email = faker.internet.email();
      await server.get(
        `/api/users.updateEmail?code=${user.getEmailUpdateToken(
          email
        )}&follow=true`,
        user
      );

      await user.reload();
      expect(user.email).toEqual(email);
    });

    it("should not allow an API key", async () => {
      const user = await buildUser();
      const previousEmail = user.email;
      const apiKey = await buildApiKey({ userId: user.id });
      const res = await server.get(
        `/api/users.updateEmail?code=${user.getEmailUpdateToken(
          faker.internet.email()
        )}&follow=true`,
        {
          redirect: "manual",
          headers: { authorization: `Bearer ${apiKey.value}` },
        }
      );

      const body = await res.json();

      expect(res.status).toEqual(403);
      expect(body.message).toEqual("Invalid authentication type");
      await user.reload();
      expect(user.email).toEqual(previousEmail);
    });
  });
});

describe("#users.update_role", () => {
  it("should require the guests entitlement to change role to guest", async () => {
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    const user = await buildUser({ teamId: team.id });

    const res = await server.post("/api/users.update_role", admin, {
      body: {
        id: user.id,
        role: UserRole.Guest,
      },
    });
    expect(res.status).toEqual(403);
    expect((await user.reload()).role).toEqual(UserRole.Member);
  });

  it("should change role to guest with the guests entitlement", async () => {
    const planSpy = vi
      .spyOn(Team.prototype, "plan", "get")
      .mockReturnValue(Plan.Business);
    onTestFinished(() => planSpy.mockRestore());
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    const user = await buildUser({ teamId: team.id });

    const res = await server.post("/api/users.update_role", admin, {
      body: {
        id: user.id,
        role: UserRole.Guest,
      },
    });
    expect(res.status).toEqual(200);
    expect((await user.reload()).role).toEqual(UserRole.Guest);
  });

  it("should remove group memberships when changing role to guest", async () => {
    const planSpy = vi
      .spyOn(Team.prototype, "plan", "get")
      .mockReturnValue(Plan.Business);
    onTestFinished(() => planSpy.mockRestore());
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    const user = await buildUser({ teamId: team.id });
    const group = await buildGroup({ teamId: team.id });
    await buildGroupUser({
      groupId: group.id,
      teamId: team.id,
      userId: user.id,
    });

    const res = await server.post("/api/users.update_role", admin, {
      body: {
        id: user.id,
        role: UserRole.Guest,
      },
    });
    expect(res.status).toEqual(200);
    expect(await GroupUser.count({ where: { userId: user.id } })).toEqual(0);
  });

  it("should promote", async () => {
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    const user = await buildUser({ teamId: team.id });

    const res = await server.post("/api/users.update_role", admin, {
      body: {
        id: user.id,
        role: UserRole.Admin,
      },
    });
    expect(res.status).toEqual(200);
    expect((await user.reload()).role).toEqual(UserRole.Admin);
  });

  it("should demote", async () => {
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    const user = await buildAdmin({ teamId: team.id });

    const res = await server.post("/api/users.update_role", admin, {
      body: {
        id: user.id,
        role: UserRole.Viewer,
      },
    });
    expect(res.status).toEqual(200);
    expect((await user.reload()).role).toEqual(UserRole.Viewer);
  });

  it("should error on same role", async () => {
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    const user = await buildAdmin({ teamId: team.id });

    const res = await server.post("/api/users.update_role", admin, {
      body: {
        id: user.id,
        role: UserRole.Admin,
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should return the same error for a user in another team", async () => {
    const admin = await buildAdmin();
    const user = await buildAdmin();

    for (const role of [UserRole.Admin, UserRole.Member]) {
      const res = await server.post("/api/users.update_role", admin, {
        body: {
          id: user.id,
          role,
        },
      });
      expect(res.status).toEqual(403);
    }
    expect((await user.reload()).role).toEqual(UserRole.Admin);
  });

  it("should return the same error for an unknown user", async () => {
    const admin = await buildAdmin();

    const res = await server.post("/api/users.update_role", admin, {
      body: {
        id: faker.string.uuid(),
        role: UserRole.Admin,
      },
    });
    expect(res.status).toEqual(403);
  });

  it("should not allow changing own role", async () => {
    const admin = await buildAdmin();
    await buildAdmin({ teamId: admin.teamId });

    const res = await server.post("/api/users.update_role", admin, {
      body: {
        id: admin.id,
        role: UserRole.Member,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toEqual("You cannot change your own role");
  });

  it("should require admin", async () => {
    const user = await buildUser();

    const res = await server.post("/api/users.update_role", user, {
      body: {
        id: user.id,
        role: UserRole.Admin,
      },
    });
    expect(res.status).toEqual(403);
  });
});

describe("#users.suspend", () => {
  it("should suspend an user", async () => {
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    const user = await buildUser({ teamId: team.id });

    const res = await server.post("/api/users.suspend", admin, {
      body: {
        id: user.id,
      },
    });
    expect(res.status).toEqual(200);
  });

  it("should not allow suspending self", async () => {
    const admin = await buildAdmin();
    const res = await server.post("/api/users.suspend", admin, {
      body: {
        id: admin.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(403);
    expect(body).toMatchSnapshot();
  });

  it("should require admin", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.suspend", user, {
      body: {
        id: user.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(403);
    expect(body).toMatchSnapshot();
  });
});

describe("#users.signout", () => {
  it("should rotate the user's JWT secret", async () => {
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    const user = await buildUser({ teamId: team.id });
    const jwtSecret = user.jwtSecret;

    const res = await server.post("/api/users.signout", admin, {
      body: {
        id: user.id,
      },
    });
    expect(res.status).toEqual(200);

    await user.reload();
    expect(user.jwtSecret).not.toEqual(jwtSecret);
    const event = await Event.findOne({
      where: { name: "users.signout", userId: user.id },
    });
    expect(event?.actorId).toEqual(admin.id);
  });

  it("should not allow signing out a user in another team", async () => {
    const admin = await buildAdmin();
    const user = await buildUser();
    const jwtSecret = user.jwtSecret;

    const res = await server.post("/api/users.signout", admin, {
      body: {
        id: user.id,
      },
    });
    expect(res.status).toEqual(403);

    await user.reload();
    expect(user.jwtSecret).toEqual(jwtSecret);
  });

  it("should require admin", async () => {
    const team = await buildTeam();
    const actor = await buildUser({ teamId: team.id });
    const user = await buildUser({ teamId: team.id });

    const res = await server.post("/api/users.signout", actor, {
      body: {
        id: user.id,
      },
    });
    expect(res.status).toEqual(403);
  });
});

describe("#users.signoutAll", () => {
  it("should schedule a task to sign out the team", async () => {
    const admin = await buildAdmin();
    const schedule = vi.spyOn(SignoutAllUsersTask.prototype, "schedule");

    const res = await server.post("/api/users.signoutAll", admin);
    expect(res.status).toEqual(200);
    expect(schedule).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: admin.teamId, actorId: admin.id })
    );
  });

  it("should require admin", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.signoutAll", user);
    expect(res.status).toEqual(403);
  });
});

describe("#users.activate", () => {
  it("should activate a suspended user", async () => {
    const team = await buildTeam();
    const admin = await buildAdmin({ teamId: team.id });
    const user = await buildUser({ teamId: team.id });

    await user.update({
      suspendedById: admin.id,
      suspendedAt: new Date(),
    });
    expect(user.isSuspended).toBe(true);
    const res = await server.post("/api/users.activate", admin, {
      body: {
        id: user.id,
      },
    });
    expect(res.status).toEqual(200);
  });

  it("should require admin", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.activate", user, {
      body: {
        id: user.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(403);
    expect(body).toMatchSnapshot();
  });
});
