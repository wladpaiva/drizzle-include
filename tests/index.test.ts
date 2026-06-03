import { relations, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { expect, test } from "vite-plus/test";
import {
  createWithParser,
  drizzleWith,
  type ParsedWith,
  type RelationPath,
  type WithTemplate,
} from "../src/index.ts";

type Equal<TLeft, TRight> =
  (<TValue>() => TValue extends TLeft ? 1 : 2) extends <TValue>() => TValue extends TRight ? 1 : 2
    ? true
    : false;

const expectExactType = <TExpected, TActual>(
  value: Equal<TActual, TExpected> extends true ? TActual : never,
) => value;

const users = sqliteTable("users", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
});

const posts = sqliteTable("posts", {
  id: integer("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  title: text("title").notNull(),
});

const comments = sqliteTable("comments", {
  id: integer("id").primaryKey(),
  postId: integer("post_id")
    .notNull()
    .references(() => posts.id),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  content: text("content").notNull(),
});

const usersRelations = relations(users, ({ many }) => ({
  posts: many(posts),
  comments: many(comments),
}));

const postsRelations = relations(posts, ({ many, one }) => ({
  author: one(users, {
    fields: [posts.userId],
    references: [users.id],
  }),
  comments: many(comments),
}));

const commentsRelations = relations(comments, ({ one }) => ({
  post: one(posts, {
    fields: [comments.postId],
    references: [posts.id],
  }),
  author: one(users, {
    fields: [comments.userId],
    references: [users.id],
  }),
}));

const schema = {
  users,
  posts,
  comments,
  usersRelations,
  postsRelations,
  commentsRelations,
};

test("creates a with object from literal relation paths", () => {
  const orderBy = () => ["posts.id"];
  const template = {
    posts: {
      columns: { id: true, title: true },
      orderBy,
      with: {
        comments: {
          with: {
            author: true,
          },
        },
      },
    },
    comments: true,
  } as const satisfies WithTemplate;

  const parser = createWithParser(template);
  const result = parser.parse(["posts.comments.author", "comments"] as const);

  expect(result).toEqual({
    posts: {
      columns: { id: true, title: true },
      orderBy,
      with: {
        comments: {
          with: {
            author: true,
          },
        },
      },
    },
    comments: true,
  });

  expect(result.posts.orderBy).toBe(orderBy);
  expectExactType<
    {
      posts: {
        readonly columns: { readonly id: true; readonly title: true };
        readonly orderBy: typeof orderBy;
        with: {
          comments: {
            with: {
              author: true;
            };
          };
        };
      };
      comments: true;
    },
    typeof result
  >(result);
});

test("keeps selected leaf options and drops unrequested descendants", () => {
  const parser = createWithParser({
    posts: {
      columns: { id: true },
      with: {
        comments: true,
      },
    },
  } as const);

  const result = parser.parse(["posts"] as const);

  expect(result).toEqual({
    posts: {
      columns: { id: true },
    },
  });

  expectExactType<
    {
      posts: {
        readonly columns: { readonly id: true };
      };
    },
    typeof result
  >(result);
});

test("collapses selected leaf objects without options to true", () => {
  const parser = createWithParser({
    posts: {
      with: {
        comments: true,
      },
    },
  } as const);

  const result = parser.parse(["posts"] as const);

  expect(result).toEqual({ posts: true });
  expectExactType<{ posts: true }, typeof result>(result);
});

test("merges duplicate and overlapping relation paths", () => {
  const parser = createWithParser({
    posts: {
      with: {
        comments: true,
        author: true,
      },
    },
  } as const);

  const result = parser.parse([
    "posts",
    "posts.comments",
    "posts.comments",
    "posts.author",
  ] as const);

  expect(result).toEqual({
    posts: {
      with: {
        comments: true,
        author: true,
      },
    },
  });

  expectExactType<
    {
      posts: {
        with: {
          comments: true;
          author: true;
        };
      };
    },
    typeof result
  >(result);
});

test("normalizes empty path segments and ignores empty paths", () => {
  const parser = createWithParser({
    posts: {
      with: {
        comments: true,
      },
    },
  } as const);

  const parseRuntimePaths = parser.parse as (paths: readonly string[]) => unknown;
  const result = parseRuntimePaths(["", ".", ".posts", "posts.", "posts..comments"]);

  expect(result).toEqual({
    posts: {
      with: {
        comments: true,
      },
    },
  });
});

test("returns an empty with object when no relation paths are selected", () => {
  const parser = createWithParser({
    posts: true,
  } as const);

  const result = parser.parse([] as const);

  expect(result).toEqual({});
  expectExactType<{}, typeof result>(result);
});

test("supports curried generic templates", () => {
  type UserWith = {
    posts?: true | { with?: { comments?: true } };
  };

  const parser = createWithParser<UserWith & WithTemplate>()({
    posts: {
      with: {
        comments: true,
      },
    },
  });

  const result = parser.parse(["posts.comments"] as const);

  expect(result).toEqual({
    posts: {
      with: {
        comments: true,
      },
    },
  });
});

test("exposes drizzle query roots as typed parser factories", () => {
  type UserWith = {
    posts?: true | { with?: { comments?: true } };
  };

  const db = {
    query: {
      users: {
        findMany(_config?: { with?: UserWith }) {
          return [];
        },
      },
    },
  };

  const parser = drizzleWith(db).users.with({
    posts: {
      with: {
        comments: true,
      },
    },
  });
  const result = parser.parse(["posts.comments"] as const);

  expect(result).toEqual({
    posts: {
      with: {
        comments: true,
      },
    },
  });
});

test("works with a real Drizzle relational query", async () => {
  const queries: Array<{ sql: string; params: unknown[]; method: string }> = [];
  const db = drizzle(
    async (querySql, params, method) => {
      queries.push({ sql: querySql, params, method });

      return { rows: [] };
    },
    { schema },
  );

  const usersWith = drizzleWith(db).users.with({
    posts: {
      extras: {
        commentCount: sql<number>`42`.as("comment_count"),
      },
      with: {
        comments: {
          columns: {
            id: true,
            content: true,
          },
          with: {
            author: {
              columns: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
    },
    comments: true,
  });

  const withValue = usersWith.parse(["posts.comments.author"] as const);

  expect(withValue).toEqual({
    posts: {
      extras: {
        commentCount: sql<number>`42`.as("comment_count"),
      },
      with: {
        comments: {
          columns: {
            id: true,
            content: true,
          },
          with: {
            author: {
              columns: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
    },
  });

  const result = await db.query.users.findMany({
    with: withValue,
  });

  expect(result).toEqual([]);
  expect(queries).toHaveLength(1);
  expect(queries[0]?.method).toBe("all");
  expect(queries[0]?.sql).toContain("posts");
  expect(queries[0]?.sql).toContain("comments");
  expect(queries[0]?.sql).toContain("author");

  const firstUser = result[0];
  const firstPost = firstUser?.posts[0];
  const firstComment = firstPost?.comments[0];

  expectExactType<number | undefined, typeof firstPost.commentCount | undefined>(
    firstPost?.commentCount,
  );
  expectExactType<{ id: number; name: string } | undefined, typeof firstComment.author | undefined>(
    firstComment?.author,
  );
});

test("exports relation path and parsed with helper types", () => {
  type Template = {
    posts: {
      columns: { id: true };
      with: {
        comments: true;
      };
    };
  };

  const path: RelationPath<Template> = "posts.comments";
  const result: ParsedWith<Template, ["posts.comments"]> = {
    posts: {
      columns: { id: true },
      with: {
        comments: true,
      },
    },
  };

  expect(path).toBe("posts.comments");
  expect(result).toEqual({
    posts: {
      columns: { id: true },
      with: {
        comments: true,
      },
    },
  });
});

test("rejects invalid literal relation paths", () => {
  const parser = createWithParser({
    posts: true,
  } as const);

  // @ts-expect-error "posts.comments" is not reachable through a terminal relation.
  parser.parse(["posts.comments"] as const);
});
