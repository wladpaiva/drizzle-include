/**
 * Allowed value for one relation in a Drizzle `with` template.
 *
 * Use `true` for a terminal relation, or provide Drizzle relation options with
 * an optional nested `with` template for reachable child relations.
 */
export type WithTemplateValue = true | ({ with?: WithTemplate } & Record<string, unknown>);

/**
 * A reusable allowlist of relations that can be selected by relation path.
 *
 * The shape mirrors Drizzle's relational query `with` option while allowing each
 * selected relation to keep options such as `columns`, `where`, `orderBy`,
 * `limit`, and `extras`.
 */
export type WithTemplate = Record<string, WithTemplateValue | undefined>;

type Defined<TValue> = NonNullable<TValue>;

/**
 * Dot-separated relation paths reachable from a `WithTemplate`.
 *
 * @example
 * ```ts
 * type Paths = RelationPath<{
 *   posts: {
 *     with: {
 *       comments: true;
 *     };
 *   };
 * }>;
 * // "posts" | "posts.comments"
 * ```
 */
export type RelationPath<TTemplate extends WithTemplate> = {
  [TKey in keyof TTemplate & string]: Defined<TTemplate[TKey]> extends true
    ? TKey
    : Defined<TTemplate[TKey]> extends { with?: infer TWith }
      ? TWith extends WithTemplate
        ? TKey | `${TKey}.${RelationPath<TWith>}`
        : TKey
      : TKey;
}[keyof TTemplate & string];

type Simplify<TValue> = { [TKey in keyof TValue]: TValue[TKey] } & {};

type WithoutNestedWith<TValue> = TValue extends object ? Omit<TValue, "with"> : {};

type LeafWithValue<TValue> = TValue extends true
  ? true
  : WithoutNestedWith<TValue> extends infer TOptions
    ? keyof TOptions extends never
      ? true
      : Simplify<TOptions>
    : true;

type AncestorWithValue<TValue, TChildWith extends object> = Simplify<
  WithoutNestedWith<TValue> & { with: TChildWith }
>;

type PathToWith<
  TTemplate extends WithTemplate,
  TPath extends string,
> = TPath extends `${infer TKey}.${infer TRest}`
  ? TKey extends keyof TTemplate & string
    ? Defined<TTemplate[TKey]> extends { with?: infer TWith }
      ? TWith extends WithTemplate
        ? {
            [TSelectedKey in TKey]: AncestorWithValue<
              Defined<TTemplate[TKey]>,
              PathToWith<TWith, TRest>
            >;
          }
        : {}
      : {}
    : {}
  : TPath extends keyof TTemplate & string
    ? { [TSelectedKey in TPath]: LeafWithValue<Defined<TTemplate[TPath]>> }
    : {};

type MergeWithValues<TLeft, TRight> = TLeft extends true
  ? TRight
  : TRight extends true
    ? TLeft
    : TLeft extends object
      ? TRight extends object
        ? MergeWithObjects<TLeft, TRight>
        : TRight
      : TRight;

type MergeWithObjects<TLeft, TRight> = Simplify<
  Omit<TLeft, keyof TRight> &
    Omit<TRight, keyof TLeft> & {
      [TKey in keyof TLeft & keyof TRight]: MergeWithValues<TLeft[TKey], TRight[TKey]>;
    }
>;

export type ParsedWith<
  TTemplate extends WithTemplate,
  TPaths extends readonly RelationPath<TTemplate>[],
> = TPaths extends readonly [infer THead extends RelationPath<TTemplate>, ...infer TTail]
  ? TTail extends readonly RelationPath<TTemplate>[]
    ? MergeWithObjects<PathToWith<TTemplate, THead>, ParsedWith<TTemplate, TTail>>
    : PathToWith<TTemplate, THead>
  : {};

/**
 * Parser bound to a specific `WithTemplate`.
 *
 * `parse` accepts a literal tuple of relation paths and returns the exact Drizzle
 * `with` object for those paths, preserving configured relation options and
 * including only the ancestors needed to reach selected descendants.
 */
export type WithParser<TTemplate extends WithTemplate> = {
  parse<
    const TPaths extends
      | readonly []
      | readonly [RelationPath<TTemplate>, ...RelationPath<TTemplate>[]],
  >(
    this: void,
    paths: TPaths,
  ): ParsedWith<TTemplate, Extract<TPaths, readonly RelationPath<TTemplate>[]>>;
};

type IncludePathNode = {
  children: Map<string, IncludePathNode>;
  terminal: boolean;
};

const createIncludePathNode = (): IncludePathNode => ({
  children: new Map(),
  terminal: false,
});

const buildIncludePathTree = (paths: readonly string[]) => {
  const root = createIncludePathNode();

  for (const path of paths) {
    const segments = path.split(".").filter(Boolean);

    if (segments.length === 0) {
      continue;
    }

    let cursor = root;

    for (const segment of segments) {
      const child = cursor.children.get(segment) ?? createIncludePathNode();
      cursor.children.set(segment, child);
      cursor = child;
    }

    cursor.terminal = true;
  }

  return root;
};

const filterWithValue = (
  templateValue: WithTemplateValue,
  pathNode: IncludePathNode,
): WithTemplateValue | undefined => {
  if (templateValue === true) {
    return true;
  }

  const { with: templateWith, ...relationOptions } = templateValue;

  if (pathNode.children.size === 0 || !templateWith) {
    return Object.keys(relationOptions).length === 0 ? true : relationOptions;
  }

  const filteredWith = filterWithTemplate(templateWith, pathNode);

  if (Object.keys(filteredWith).length === 0) {
    return pathNode.terminal
      ? Object.keys(relationOptions).length === 0
        ? true
        : relationOptions
      : undefined;
  }

  return {
    ...relationOptions,
    with: filteredWith,
  };
};

const filterWithTemplate = (template: WithTemplate, pathNode: IncludePathNode): WithTemplate =>
  Object.fromEntries(
    [...pathNode.children.entries()]
      .filter(([relationName]) => relationName in template)
      .map(([relationName, childPathNode]) => {
        const relationValue = filterWithValue(template[relationName]!, childPathNode);

        return relationValue ? [relationName, relationValue] : undefined;
      })
      .filter((entry): entry is [string, WithTemplateValue] => entry !== undefined),
  );

const createParser = <const TTemplate extends WithTemplate>(
  template: TTemplate,
): WithParser<TTemplate> => ({
  parse(paths) {
    return filterWithTemplate(template, buildIncludePathTree(paths)) as ParsedWith<
      TTemplate,
      typeof paths
    >;
  },
});

/**
 * Create a standalone parser factory constrained by an explicit Drizzle `with`
 * type.
 *
 * Use this overload when you already have the query root's `with` type and want
 * the template to be checked against it.
 *
 * @example
 * ```ts
 * const usersWith = createWithParser<UserWith>()({
 *   posts: { with: { comments: true } },
 * });
 * ```
 */
export function createWithParser<TWith extends WithTemplate>(): <
  const TTemplate extends TWith & WithTemplate,
>(
  template: TTemplate,
) => WithParser<TTemplate>;
/**
 * Create a standalone parser from a literal relation template.
 *
 * @example
 * ```ts
 * const usersWith = createWithParser({
 *   posts: { with: { comments: true } },
 * });
 *
 * const withValue = usersWith.parse(["posts.comments"] as const);
 * ```
 */
export function createWithParser<const TTemplate extends WithTemplate>(
  template: TTemplate,
): WithParser<TTemplate>;
export function createWithParser(template?: WithTemplate) {
  return template ? createParser(template) : createParser;
}

type FindManyWith<TQueryRoot> = TQueryRoot extends { findMany: infer TFindMany }
  ? TFindMany extends (config?: infer TConfig, ...rest: infer _TRest) => unknown
    ? NonNullable<TConfig> extends { with?: infer TWith }
      ? NonNullable<TWith> & WithTemplate
      : WithTemplate
    : WithTemplate
  : WithTemplate;

/**
 * Typed helper shape returned by `drizzleWith`.
 *
 * Each key matches a Drizzle `db.query` root and exposes a `with` method whose
 * template is checked against that root's `findMany` `with` option when Drizzle
 * exposes it.
 */
export type DrizzleWith<TDatabase extends { query: Record<string, unknown> }> = {
  [TQueryRoot in keyof TDatabase["query"] & string]: {
    with<const TTemplate extends FindManyWith<TDatabase["query"][TQueryRoot]>>(
      template: TTemplate,
    ): WithParser<TTemplate>;
  };
};

/**
 * Create parser factories for every Drizzle relational query root.
 *
 * @example
 * ```ts
 * const usersWith = drizzleWith(db).users.with({
 *   posts: { with: { comments: true } },
 * });
 *
 * await db.query.users.findMany({
 *   with: usersWith.parse(["posts.comments"] as const),
 * });
 * ```
 */
export function drizzleWith<TDatabase extends { query: Record<string, unknown> }>(
  _database: TDatabase,
): DrizzleWith<TDatabase> {
  return new Proxy(
    {},
    {
      get: (_target, property) => {
        if (typeof property !== "string") {
          return undefined;
        }

        return {
          with: createParser,
        };
      },
    },
  ) as DrizzleWith<TDatabase>;
}
