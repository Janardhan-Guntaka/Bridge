import { Inngest } from "inngest";

export const inngest = new Inngest({
  id: "bridge",
  eventKey: process.env.INNGEST_EVENT_KEY,
});

export type BridgeEvents = {
  "bridge/push.send": {
    data: {
      user_ids: string[];
      title: string;
      body: string;
      data?: Record<string, unknown>;
    };
  };
  "bridge/meetup.complete": {
    data: {
      event_id: string;
    };
  };
  "bridge/reconnect.weekly": {
    data: Record<string, never>;
  };
};
