import { Router } from 'express';
import { buildSchema, graphql, parse, validate, GraphQLError } from 'graphql';
import { z } from 'zod';
import { db } from '../../database/sqlite.ts';
import { currentUser } from '../../middleware/auth.middleware.ts';
import { asyncRoute } from '../../utils/http.ts';
import { invalidateCatalog } from '../cache/cache.routes.ts';
import { publishCatalog } from '../realtime/realtime.routes.ts';

const schema = buildSchema(`
  type Product { id: ID!, name: String!, price: Int!, stock: Int!, category: Category }
  type Category { id: ID!, name: String!, products: [Product!]! }
  type User { id: ID!, name: String!, email: String!, role: String! }
  input ProductInput { name: String!, price: Int!, stock: Int!, categoryId: Int }
  type Query { products(limit: Int = 20): [Product!]!, product(id: ID!): Product, categories: [Category!]!, me: User! }
  type Mutation { createProduct(input: ProductInput!): Product! }
`);
type Row = Record<string, unknown>;
function mapProduct(row: Row) {
  return {
    ...row,
    category: () => {
      const category = row.category_id
        ? db.prepare('SELECT id,name FROM categories WHERE id=?').get(Number(row.category_id))
        : null;
      return category ? mapCategory(category) : null;
    },
  };
}
function mapCategory(row: Row) {
  return {
    ...row,
    products: () =>
      db
        .prepare('SELECT * FROM products WHERE category_id=? AND deleted_at IS NULL LIMIT 100')
        .all(Number(row.id))
        .map(mapProduct),
  };
}
export const router = Router();
router.post(
  '/graphql',
  asyncRoute(async (req, res) => {
    const data = z
      .object({
        query: z.string().min(1).max(10000),
        variables: z.record(z.unknown()).optional(),
        operationName: z.string().optional(),
      })
      .parse(req.body);
    const root = {
      products: ({ limit }: { limit: number }) =>
        db
          .prepare('SELECT * FROM products WHERE deleted_at IS NULL ORDER BY id LIMIT ?')
          .all(z.number().int().min(1).max(100).parse(limit))
          .map(mapProduct),
      product: ({ id }: { id: string }) => {
        const row = db
          .prepare('SELECT * FROM products WHERE id=? AND deleted_at IS NULL')
          .get(z.coerce.number().int().positive().parse(id));
        return row ? mapProduct(row) : null;
      },
      categories: () => db.prepare('SELECT id,name FROM categories').all().map(mapCategory),
      me: () => currentUser(req),
      createProduct: async ({ input }: { input: unknown }) => {
        if (currentUser(req).role !== 'admin') throw new GraphQLError('Administrator required');
        const p = z
          .object({
            name: z.string().min(1),
            price: z.number().int().nonnegative(),
            stock: z.number().int().nonnegative(),
            categoryId: z.number().int().positive().nullable().optional(),
          })
          .parse(input);
        const row = db
          .prepare(
            'INSERT INTO products(name,price,stock,category_id) VALUES (?,?,?,?) RETURNING *',
          )
          .get(p.name, p.price, p.stock, p.categoryId ?? null)!;
        await invalidateCatalog();
        publishCatalog();
        return mapProduct(row);
      },
    };
    // The schema has a cyclic relation, so cap the total nested selection count before execution.
    let document;
    try {
      document = parse(data.query);
    } catch {
      res.status(400).json({ errors: [{ message: 'Invalid GraphQL syntax' }] });
      return;
    }
    const errors = validate(schema, document);
    if (errors.length) {
      res.status(400).json({ errors });
      return;
    }
    const fragments = new Map(
      document.definitions
        .filter((def) => def.kind === 'FragmentDefinition')
        .map((def) => [def.name.value, def.selectionSet]),
    );
    let fields = 0;
    function check(set: import('graphql').SelectionSetNode, depth: number) {
      if (depth > 5) throw new GraphQLError('Query too deep');
      for (const selection of set.selections) {
        if (++fields > 50) throw new GraphQLError('Too many query fields');
        if (selection.kind === 'FragmentSpread') {
          const fragment = fragments.get(selection.name.value);
          if (fragment) check(fragment, depth + 1);
        } else if (selection.selectionSet) check(selection.selectionSet, depth + 1);
      }
    }
    try {
      for (const definition of document.definitions)
        if (definition.kind === 'OperationDefinition') check(definition.selectionSet, 1);
    } catch (error) {
      res.status(400).json({ errors: [{ message: (error as Error).message }] });
      return;
    }
    const result = await graphql({
      schema,
      source: data.query,
      rootValue: root,
      variableValues: data.variables,
      operationName: data.operationName,
    });
    res.json(result);
  }),
);
