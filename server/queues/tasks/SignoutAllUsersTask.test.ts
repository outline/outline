import { Event } from "@server/models";
import { buildAdmin, buildUser } from "@server/test/factories";
import SignoutAllUsersTask from "./SignoutAllUsersTask";

describe("SignoutAllUsersTask", () => {
  it("should rotate the JWT secret of every other user in the team", async () => {
    const admin = await buildAdmin();
    const user = await buildUser({ teamId: admin.teamId });
    const otherTeamUser = await buildUser();
    const secrets = [admin, user, otherTeamUser].map((u) => u.jwtSecret);

    await new SignoutAllUsersTask().perform({
      teamId: admin.teamId,
      actorId: admin.id,
      ip: "127.0.0.1",
    });

    await Promise.all([admin.reload(), user.reload(), otherTeamUser.reload()]);
    expect(admin.jwtSecret).toEqual(secrets[0]);
    expect(user.jwtSecret).not.toEqual(secrets[1]);
    expect(otherTeamUser.jwtSecret).toEqual(secrets[2]);

    const event = await Event.findOne({
      where: { name: "users.signout", userId: user.id },
    });
    expect(event?.actorId).toEqual(admin.id);
    expect(event?.ip).toEqual("127.0.0.1");
  });
});
