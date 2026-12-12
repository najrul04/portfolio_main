// Topic groups / series a post can belong to (AI Engineering, JavaScript
// relearning, ...). The list lives on the server; the admin adds groups from
// the editor. Mirrors the backend PostGroup type.
export interface PostGroup {
   id: string;
   key: string; // URL-safe name, used by the /blog filter
   name: string;
   postCount?: number; // live posts in the group (from the `groups` query)
}
