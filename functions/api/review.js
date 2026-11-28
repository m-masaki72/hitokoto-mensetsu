import { handle } from "../../server/api.mjs";

export const onRequest = ctx => handle(ctx, "review");
