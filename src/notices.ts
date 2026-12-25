const notices = new Set<string>();
let listener: ((message: string) => void) | null = null;

export const notice = (message: string): void => {
  if (notices.has(message)) return;
  notices.add(message);
  listener?.(message);
};

export const onNotice = (receive: (message: string) => void): void => {
  listener = receive;
  for (const message of notices) receive(message);
};

export const reportRejections = (): void => {
  process.on("unhandledRejection", (reason) => {
    const { message, stack } = (reason ?? {}) as { message?: string; stack?: string };
    notice(`script: ${process.env.SCENELOOM_TRACE ? stack : (message ?? (reason as { target?: { src?: string } } | null)?.target?.src ?? String(reason))}`);
  });
};
