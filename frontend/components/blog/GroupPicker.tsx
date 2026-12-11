'use client';

import { useState } from 'react';
import { useMutation } from '@apollo/client';
import { AiOutlineClose, AiOutlinePlus } from 'react-icons/ai';
import { useDialog } from '@/components/ui/DialogProvider';
import { CREATE_GROUP, DELETE_GROUP } from '@/lib/graphql/mutations';
import type { PostGroup } from '@/lib/groups';

interface GroupPickerProps {
   groups: PostGroup[];
   value: string; // group id, '' = no group
   onChange: (id: string) => void;
   disabled?: boolean;
}

// "Group" in the post editor: one chip per group plus "+ New group".
// New groups show up as a /blog filter once they have a published post.
const GroupPicker = ({ groups, value, onChange, disabled = false }: GroupPickerProps) => {
   const { confirm } = useDialog();
   const [adding, setAdding] = useState(false);
   const [name, setName] = useState('');
   const [error, setError] = useState<string | null>(null);

   const [createGroup, { loading: saving }] = useMutation<{ createGroup: PostGroup }>(CREATE_GROUP, {
      refetchQueries: ['Groups'],
      awaitRefetchQueries: true,
   });
   const [deleteGroup] = useMutation(DELETE_GROUP, { refetchQueries: ['Groups'] });

   const resetAdd = () => {
      setAdding(false);
      setName('');
      setError(null);
   };

   const handleSave = async () => {
      if (!name.trim()) {
         setError('Give the group a name.');
         return;
      }
      try {
         const { data } = await createGroup({ variables: { name: name.trim() } });
         if (data) onChange(data.createGroup.id); // put this post in it straight away
         resetAdd();
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not add it. Try again.');
      }
   };

   const handleDelete = async (g: PostGroup) => {
      const ok = await confirm({
         title: `Remove the ${g.name} group?`,
         message: "Its posts stay published, they just won't be in a group any more.",
         confirmLabel: 'Remove',
      });
      if (!ok) return;
      if (value === g.id) onChange('');
      await deleteGroup({ variables: { id: g.id } }).catch(() => {});
   };

   return (
      <div className="platform_picker">
         <div className="platform_picker_list" role="radiogroup" aria-label="Group">
            <button
               type="button"
               role="radio"
               aria-checked={value === ''}
               className={`platform_chip ${value === '' ? 'is-active' : ''}`}
               onClick={() => onChange('')}
               disabled={disabled}
            >
               None
            </button>
            {groups.map((g) => (
               <span key={g.id} className="platform_chip_wrap">
                  <button
                     type="button"
                     role="radio"
                     aria-checked={value === g.id}
                     className={`platform_chip ${value === g.id ? 'is-active' : ''}`}
                     onClick={() => onChange(g.id)}
                     disabled={disabled}
                  >
                     {g.name}
                  </button>
                  <button
                     type="button"
                     className="platform_chip_remove"
                     onClick={() => void handleDelete(g)}
                     disabled={disabled}
                     title={`Remove the ${g.name} group`}
                     aria-label={`Remove the ${g.name} group`}
                  >
                     <AiOutlineClose />
                  </button>
               </span>
            ))}
            {!adding && (
               <button
                  type="button"
                  className="platform_chip platform_chip--add"
                  onClick={() => setAdding(true)}
                  disabled={disabled}
               >
                  <AiOutlinePlus aria-hidden /> New group
               </button>
            )}
         </div>

         {adding && (
            <div className="platform_add">
               <input
                  type="text"
                  className="platform_add_name"
                  value={name}
                  onChange={(e) => {
                     setName(e.target.value);
                     setError(null);
                  }}
                  onKeyDown={(e) => {
                     // Enter must not submit the whole post form.
                     if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSave();
                     }
                     if (e.key === 'Escape') resetAdd();
                  }}
                  placeholder="Name, e.g. AI Engineering"
                  maxLength={40}
                  autoFocus
                  disabled={saving}
               />
               {error && <small className="platform_add_error">{error}</small>}
               <div className="platform_add_actions">
                  <button type="button" className="platform_add_cancel" onClick={resetAdd} disabled={saving}>
                     Cancel
                  </button>
                  <button
                     type="button"
                     className="platform_add_save"
                     onClick={() => void handleSave()}
                     disabled={saving}
                  >
                     {saving ? 'Adding…' : 'Add'}
                  </button>
               </div>
            </div>
         )}
      </div>
   );
};

export default GroupPicker;
