/** Mitteilungen zu wichtigen Ereignissen; ein Problem meldet sich nur einmal, bis es behoben ist. */

export type Notice = { title: string; body: string; url: string; tag: string };

export type Alerts = {
  /** immer melden */
  info(n: Notice): void;
  /** melden, wenn das Problem `n.tag` noch nicht gemeldet ist */
  problem(n: Notice): void;
  /** Problem behoben – tritt es wieder auf, wird es wieder gemeldet */
  resolved(tag: string): void;
};

/** Verschickt im Hintergrund: eine gescheiterte Mitteilung hält nie den eigentlichen Ablauf auf. */
export const createAlerts = (send: (n: Notice) => Promise<void>, onError: (err: unknown) => void): Alerts => {
  const open = new Set<string>();
  const info = (n: Notice) => void send(n).catch(onError);
  return {
    info,
    problem: (n) => {
      if (open.has(n.tag)) return;
      open.add(n.tag);
      info(n);
    },
    resolved: (tag) => void open.delete(tag),
  };
};
