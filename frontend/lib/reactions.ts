// LinkedIn-style reaction types and how they look. Shared by the reaction bar
// on a post and the stacked emojis on blog cards, so both always match.
// Same fixed order the backend uses (REACTION_TYPES in social.resolver.ts).

export type ReactionType = 'LIKE' | 'LOVE' | 'HAHA' | 'INSIGHTFUL' | 'CELEBRATE' | 'WOW';

export const REACTIONS: { type: ReactionType; emoji: string; label: string }[] = [
   { type: 'LIKE', emoji: '👍', label: 'Like' },
   { type: 'LOVE', emoji: '❤️', label: 'Love' },
   { type: 'HAHA', emoji: '😂', label: 'Haha' },
   { type: 'INSIGHTFUL', emoji: '💡', label: 'Insightful' },
   { type: 'CELEBRATE', emoji: '👏', label: 'Celebrate' },
   { type: 'WOW', emoji: '😮', label: 'Wow' },
];

export const reactionMeta = (type: ReactionType) => REACTIONS.find((r) => r.type === type);
