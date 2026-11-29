'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@apollo/client';
import { POST_REACTIONS } from '@/lib/graphql/queries';
import { REACT } from '@/lib/graphql/mutations';
import { getVisitorId } from '@/lib/visitorId';

export type ReactionType = 'LIKE' | 'LOVE' | 'HAHA' | 'INSIGHTFUL' | 'CELEBRATE' | 'WOW';

interface ReactionCount {
   type: ReactionType;
   count: number;
}

interface ReactionState {
   counts: ReactionCount[];
   total: number;
   myReaction: ReactionType | null;
}

interface PostReactionsResult {
   postReactions: ReactionState & { postId: string };
}

interface ReactResult {
   react: ReactionState & { postId: string };
}

// Same fixed order the backend returns.
const REACTIONS: { type: ReactionType; emoji: string; label: string }[] = [
   { type: 'LIKE', emoji: '👍', label: 'Like' },
   { type: 'LOVE', emoji: '❤️', label: 'Love' },
   { type: 'HAHA', emoji: '😂', label: 'Haha' },
   { type: 'INSIGHTFUL', emoji: '💡', label: 'Insightful' },
   { type: 'CELEBRATE', emoji: '👏', label: 'Celebrate' },
   { type: 'WOW', emoji: '😮', label: 'Wow' },
];

const EMPTY: ReactionState = {
   counts: REACTIONS.map(({ type }) => ({ type, count: 0 })),
   total: 0,
   myReaction: null,
};

// Mirrors the backend rule: same type again removes it, another type switches.
const applyLocally = (state: ReactionState, type: ReactionType): ReactionState => {
   const previous = state.myReaction;
   const next = previous === type ? null : type;
   const counts = state.counts.map((c) => {
      let count = c.count;
      if (c.type === previous) count -= 1;
      if (c.type === next) count += 1;
      return { ...c, count: Math.max(0, count) };
   });
   return { counts, total: counts.reduce((sum, c) => sum + c.count, 0), myReaction: next };
};

const toState = (r: ReactionState): ReactionState => ({
   counts: r.counts,
   total: r.total,
   myReaction: r.myReaction,
});

interface PostReactionsProps {
   postId: string;
}

const PostReactions = ({ postId }: PostReactionsProps) => {
   const [visitorId, setVisitorId] = useState<string | null>(null);
   // WHY local state (not the Apollo cache): PostReactions has no id, so it is
   // not normalized; local state makes the optimistic update and the rollback
   // on error simple and explicit.
   const [state, setState] = useState<ReactionState>(EMPTY);
   const [error, setError] = useState<string | null>(null);
   // WHY one request at a time: fast clicks would otherwise race on the
   // server. While a request is in flight only the latest wanted reaction is
   // remembered and sent once the pending one finishes.
   const inFlight = useRef(false);
   const wanted = useRef<ReactionType | null | undefined>(undefined);
   // Last state the server confirmed, used to roll back on error.
   const confirmed = useRef<ReactionState>(EMPTY);

   // WHY after mount: localStorage only exists in the browser.
   useEffect(() => {
      setVisitorId(getVisitorId());
   }, []);

   const { data } = useQuery<PostReactionsResult>(POST_REACTIONS, {
      variables: { postId, visitorId },
      skip: !visitorId,
      fetchPolicy: 'network-only',
   });

   useEffect(() => {
      if (data?.postReactions && !inFlight.current) {
         const next = toState(data.postReactions);
         confirmed.current = next;
         setState(next);
      }
   }, [data]);

   const [react] = useMutation<ReactResult>(REACT);

   // Sends the latest wanted reaction, then any newer one picked meanwhile.
   const flush = async (id: string) => {
      inFlight.current = true;
      while (wanted.current !== undefined) {
         const target = wanted.current;
         wanted.current = undefined;
         try {
            const result = await react({ variables: { postId, visitorId: id, type: target } });
            if (result.errors?.length || !result.data) {
               throw new Error(result.errors?.[0]?.message ?? 'Could not save your reaction.');
            }
            confirmed.current = toState(result.data.react);
            // A newer click is queued: keep showing its optimistic state.
            if (wanted.current === undefined) setState(confirmed.current);
         } catch (err) {
            wanted.current = undefined;
            setState(confirmed.current);
            setError(err instanceof Error ? err.message : 'Could not save your reaction.');
         }
      }
      inFlight.current = false;
   };

   const handleReact = (type: ReactionType) => {
      if (!visitorId) return;
      const next = applyLocally(state, type);
      setState(next);
      setError(null);
      wanted.current = next.myReaction;
      if (!inFlight.current) void flush(visitorId);
   };

   const countOf = (type: ReactionType) => state.counts.find((c) => c.type === type)?.count ?? 0;

   return (
      <div className="post_reactions">
         <div className="post_reactions_bar" role="group" aria-label="React to this post">
            {REACTIONS.map(({ type, emoji, label }) => {
               const mine = state.myReaction === type;
               const count = countOf(type);
               return (
                  <button
                     key={type}
                     type="button"
                     className={`post_reaction_btn ${mine ? 'is-mine' : ''}`}
                     onClick={() => handleReact(type)}
                     aria-pressed={mine}
                     aria-label={`${label}${count ? `, ${count}` : ''}`}
                     title={label}
                     disabled={!visitorId}
                  >
                     <span className="post_reaction_emoji" aria-hidden>
                        {emoji}
                     </span>
                     {count > 0 && <span className="post_reaction_count">{count}</span>}
                  </button>
               );
            })}
         </div>
         <span className="post_reactions_total text-light">
            {state.total === 0
               ? 'Be the first to react'
               : `${state.total} reaction${state.total === 1 ? '' : 's'}`}
         </span>
         {error && (
            <span className="post_reactions_error" role="alert">
               {error}
            </span>
         )}
      </div>
   );
};

export default PostReactions;
