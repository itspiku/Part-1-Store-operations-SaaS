import { createServer } from "node:net";

/** A tiny mail server that keeps what it receives, so tests send real email without leaving this computer. */
export async function startMailbox() {
  const messages: { to: string; body: string }[] = [];
  const server = createServer((socket) => {
    let buffer = "";
    let to = "";
    let inMessage = false;
    socket.on("error", () => {});
    socket.write("220 test\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (;;) {
        const end = buffer.indexOf(inMessage ? "\r\n.\r\n" : "\r\n");
        if (end < 0) return;
        const text = buffer.slice(0, end);
        buffer = buffer.slice(end + (inMessage ? 5 : 2));
        if (inMessage) {
          // Undo quoted-printable: soft line breaks and =3D style codes.
          const body = text.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
          messages.push({ to, body });
          inMessage = false;
          socket.write("250 ok\r\n");
        } else if (/^DATA/i.test(text)) {
          inMessage = true;
          socket.write("354 go\r\n");
        } else if (/^QUIT/i.test(text)) {
          socket.end("221 bye\r\n");
        } else {
          to = /^RCPT TO:<(.+?)>/i.exec(text)?.[1] ?? to;
          socket.write("250 ok\r\n");
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return { url: `smtp://127.0.0.1:${port}`, messages, close: () => new Promise((resolve) => server.close(resolve)) };
}
