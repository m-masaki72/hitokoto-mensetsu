import { handle } from "../../server/api.mjs";

export const onRequestGet = ctx => handle(ctx, "health");
