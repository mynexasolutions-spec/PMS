import { addMessage, canChat, chatPeople, deleteMessage, getMessage, getMessages, isCaughtUp, listChats, markRead, unreadTotal } from "@/lib/db/expenseChat";
import { getProject } from "@/lib/db/expenses";
import { createNotification } from "@/lib/db/repo";
import { loadFolder } from "@/lib/expenseApi";
import { fail, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 2000;

/**
 * ?summary=1            → { unread } across the user's chats (tab badge).
 * (no projectId)        → { chats }: every project chat the user is in.
 * ?projectId=&after=    → { messages, people } of one chat (only newer than `after`), and marks it read.
 */
export async function GET(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;
  const url = new URL(request.url);
  if (url.searchParams.get("summary")) return Response.json({ unread: unreadTotal(ctx.folderId, ctx.user.id, ctx.isAdmin) });

  const projectId = Number(url.searchParams.get("projectId"));
  if (!projectId) return Response.json({ chats: listChats(ctx.folderId, ctx.user.id, ctx.isAdmin) });

  const project = getProject(ctx.folderId, projectId);
  if (!canChat(ctx, project)) return fail("Chat not found.", 404);
  const after = Math.max(0, Number(url.searchParams.get("after")) || 0);
  const messages = getMessages(project.id, after);
  markRead(project.id, ctx.user.id);
  return Response.json({ messages, people: chatPeople(ctx.folderId, project) });
}

/** { projectId, body } posts a message. The others in the chat get one notification when it starts a new unread run. */
export async function POST(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;
  const input = await readJson(request);
  const project = input ? getProject(ctx.folderId, Number(input.projectId)) : null;
  if (!canChat(ctx, project)) return fail("Chat not found.", 404);
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!body) return fail("Write a message.");
  if (body.length > MAX_BODY) return fail(`Keep the message under ${MAX_BODY} characters.`);

  const others = chatPeople(ctx.folderId, project).filter((p) => p.userId !== ctx.user.id);
  const toNotify = others.filter((p) => isCaughtUp(project.id, p.userId));
  const message = addMessage(project.id, ctx.user.id, body);
  for (const person of toNotify) {
    try {
      createNotification({
        userId: person.userId,
        title: `New message · ${project.name}`,
        message: `${ctx.user.name}: ${body.slice(0, 140)}`,
        link: `/expenses/${ctx.folderId}?tab=chat&project=${project.id}`,
      });
    } catch (err) {
      console.error("Failed to notify chat member:", err);
    }
  }
  return Response.json({ message }, { status: 201 });
}

/** ?messageId= deletes a message: your own, or any message for a folder admin. */
export async function DELETE(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;
  const message = getMessage(Number(new URL(request.url).searchParams.get("messageId")));
  const project = message ? getProject(ctx.folderId, message.projectId) : null;
  if (!message || !canChat(ctx, project)) return fail("Message not found.", 404);
  if (message.userId !== ctx.user.id && !ctx.isAdmin) return fail("You can only delete your own messages.", 403);
  deleteMessage(message.id);
  return new Response(null, { status: 204 });
}
