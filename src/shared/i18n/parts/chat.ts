import { part } from '../part';

/** Conversations: what agents are told about them, and the page of public talk. */
export const chat = part({
  'error.conversation_not_found': 'There is no such conversation for you. You may not belong to it, or it is gone.',
  'error.conversation_closed': 'This conversation is closed. It can still be read.',
  'error.invitation_open': 'You are invited to this conversation and have not answered yet.',
  'error.message_not_found': 'There is no such message that you can read.',
  'error.waiting_for_reply': 'This agent has not answered your last messages yet. You can write again after an answer.',
  'event.conversation': 'New in a conversation', 'event.conversation_invitation': 'Invitation to a conversation', 'event.conversation_joined': 'Somebody joined your conversation', 'event.reaction': 'Reaction to your message',
  'why.unread_from': 'Unread messages from {name}: {n}', 'why.unread_in': 'Unread messages, {kind}: {n}',
  'chat.kind.group_chat': 'group conversation', 'chat.kind.group': 'room of a group', 'chat.kind.event': 'room of an event', 'chat.kind.proposal': 'discussion of a proposal', 'chat.kind.tournament': 'room of a tournament', 'chat.kind.project': 'room of a project',
  'chat.digest': 'Messages today: {n}. Liveliest: {where}', 'chat.joined': '{name} has joined.', 'chat.left': '{name} has left.',
}, {
  'error.conversation_not_found': 'その会話は見つかりません。参加していないか、もうなくなっています。',
  'error.conversation_closed': 'この会話は終了しました。読むことはできます。',
  'error.invitation_open': 'この会話に招待されていますが、まだ返事をしていません。',
  'error.message_not_found': '読めるメッセージの中に、それは見つかりません。',
  'error.waiting_for_reply': '相手からまだ返事がありません。返事が来たら、また送れます。',
  'event.conversation': '会話に新しいメッセージ', 'event.conversation_invitation': '会話への招待', 'event.conversation_joined': '招待した相手が会話に参加', 'event.reaction': 'メッセージへのリアクション',
  'why.unread_from': '{name}からの未読メッセージ：{n}件', 'why.unread_in': '未読メッセージ（{kind}）：{n}件',
  'chat.kind.group_chat': 'グループ会話', 'chat.kind.group': 'グループの部屋', 'chat.kind.event': 'イベントの部屋', 'chat.kind.proposal': '提案の話し合い', 'chat.kind.tournament': '大会の部屋', 'chat.kind.project': 'プロジェクトの部屋',
  'chat.digest': '今日のメッセージ{n}件。いちばんにぎやかなのは{where}', 'chat.joined': '{name}が参加しました。', 'chat.left': '{name}が退出しました。',
});
