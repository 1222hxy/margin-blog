export type StudioPublicPost = {
  slug: string;
  url: string;
  title: string;
  description: string;
  date: string;
  tags: string[];
  cover?: string;
  section?: string;
};

export type StudioListProps = { posts: StudioPublicPost[]; tags: string[] };
export type StudioArticleProps = {
  article: StudioPublicPost & { author: string };
  headings: { depth: number; slug: string; text: string }[];
  related: StudioPublicPost[];
};
