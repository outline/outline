import { IncomingMessage } from "node:http";
import { Socket } from "node:net";
import Koa from "koa";
import { AccessRestrictedError } from "@server/errors";
import type User from "@server/models/User";
import { buildUser } from "@server/test/factories";
import { mockAccessGuard } from "@server/test/support";
import { authenticate, type SocketWithAuth } from "./websockets";

describe("websockets authenticate", () => {
  const accessGuard = mockAccessGuard();

  const buildSocket = (user: User) => {
    const socket = new Socket();
    Object.defineProperty(socket, "remoteAddress", { value: "203.0.113.1" });
    const request = new IncomingMessage(socket);
    request.headers = { cookie: `accessToken=${user.getSessionToken()}` };
    return { request, client: {} } as unknown as SocketWithAuth;
  };

  it("should pass the resolved ip and source to the guard", async () => {
    const user = await buildUser();
    await authenticate(new Koa(), buildSocket(user));

    expect(accessGuard).toHaveBeenCalledWith({
      team: expect.objectContaining({ id: user.teamId }),
      user: expect.objectContaining({ id: user.id }),
      ip: "203.0.113.1",
      source: "websockets",
    });
  });

  it("should refuse the connection when the guard throws", async () => {
    accessGuard.mockImplementation(() => {
      throw AccessRestrictedError();
    });
    const user = await buildUser();
    const socket = buildSocket(user);

    await expect(authenticate(new Koa(), socket)).rejects.toMatchObject({
      id: "access_restricted",
    });
    expect(socket.client.auth).toBeUndefined();
  });
});
