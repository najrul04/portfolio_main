import { AiOutlineComment } from 'react-icons/ai';
import { reactionMeta, type ReactionType } from '@/lib/reactions';

interface CardEngagementProps {
   reactionCount: number;
   commentCount: number;
   // Most-used reaction types first (from the posts query's topReactions).
   topReactions: ReactionType[];
}

// "👍❤️ 12 · 💬 3" on blog cards, like the summary under a LinkedIn post.
// Renders nothing until someone has reacted or commented, so new posts
// don't advertise zeros.
const CardEngagement = ({ reactionCount, commentCount, topReactions }: CardEngagementProps) => {
   if (reactionCount === 0 && commentCount === 0) return null;
   const reactionLabel = `${reactionCount} reaction${reactionCount === 1 ? '' : 's'}`;
   const commentLabel = `${commentCount} comment${commentCount === 1 ? '' : 's'}`;
   const names = topReactions.map((t) => reactionMeta(t)?.label).filter(Boolean).join(', ');

   return (
      <span className="card_engage">
         {reactionCount > 0 && (
            <span className="card_engage_item" title={names ? `${reactionLabel}: ${names}` : reactionLabel}>
               <span className="card_engage_emojis" aria-hidden>
                  {topReactions.map((type) => (
                     <span key={type} className="card_engage_emoji">
                        {reactionMeta(type)?.emoji}
                     </span>
                  ))}
               </span>
               <span className="sr-only">{reactionLabel}</span>
               <span aria-hidden>{reactionCount}</span>
            </span>
         )}
         {commentCount > 0 && (
            <span className="card_engage_item card_engage_item--comments" title={commentLabel}>
               <AiOutlineComment aria-hidden />
               <span className="sr-only">{commentLabel}</span>
               <span aria-hidden>{commentCount}</span>
            </span>
         )}
      </span>
   );
};

export default CardEngagement;
