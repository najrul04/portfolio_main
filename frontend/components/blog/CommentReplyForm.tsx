'use client';

import { useState, type FormEvent } from 'react';
import { useMutation } from '@apollo/client';
import { ADD_COMMENT } from '@/lib/graphql/mutations';
import { COMMENTS } from '@/lib/graphql/queries';

// Same limits the backend enforces.
const MAX_BODY = 2000;
const MIN_BODY = 2;

interface CommentReplyFormProps {
   postId: string;
   parentId: string;
   parentName: string;
   onClose: () => void;
}

// The author's reply to one comment. Used under comments on the post page and
// in the admin Comments tab. The backend only accepts replies from the admin
// and fills in the author's name.
const CommentReplyForm = ({ postId, parentId, parentName, onClose }: CommentReplyFormProps) => {
   const [body, setBody] = useState('');
   const [error, setError] = useState<string | null>(null);
   const [addComment, { loading: sending }] = useMutation(ADD_COMMENT, {
      // Both lists that can show the reply: the post page and the admin tab.
      refetchQueries: [{ query: COMMENTS, variables: { postId } }, 'AdminComments'],
      awaitRefetchQueries: true,
   });

   const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (body.trim().length < MIN_BODY) {
         setError('Please write a reply.');
         return;
      }
      setError(null);
      try {
         const result = await addComment({ variables: { input: { postId, parentId, body: body.trim() } } });
         // errorPolicy 'all' resolves GraphQL errors instead of throwing.
         if (result.errors?.length) {
            const { message } = result.errors[0];
            setError(message.includes('Not authenticated') ? 'Your session expired. Please sign in again.' : message);
            return;
         }
         onClose();
      } catch {
         setError('Could not post your reply. Please try again.');
      }
   };

   return (
      <form className="post_reply_form" onSubmit={handleSubmit} noValidate>
         <label className="post_comment_field">
            <span>Reply to {parentName}</span>
            <textarea
               value={body}
               onChange={(e) => setBody(e.target.value)}
               maxLength={MAX_BODY}
               rows={3}
               disabled={sending}
               autoFocus
            />
         </label>
         {error && (
            <p className="post_comments_error" role="alert">
               {error}
            </p>
         )}
         <div className="post_reply_actions">
            <button type="button" className="post_reply_toggle" onClick={onClose} disabled={sending}>
               Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={sending}>
               {sending ? 'Posting…' : 'Post reply'}
            </button>
         </div>
      </form>
   );
};

export default CommentReplyForm;
