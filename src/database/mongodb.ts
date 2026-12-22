import { MongoClient, type Filter } from 'mongodb';
import { randomUUID } from 'node:crypto';
import type { Item, Query, Repository } from '../modules/database-lab/lab.schemas.ts';
import { HttpError } from '../utils/http.ts';
type Document = Item & { _id: string };
export function mongoRepository(url: string): Repository {
  const client = new MongoClient(url, { serverSelectionTimeoutMS: 5000 });
  const collection = client
    .db(process.env.MONGO_DATABASE || 'learning')
    .collection<Document>('items');
  return {
    async init() {
      await client.connect();
      await collection.createIndex({ category: 1 });
      await collection.createIndex({ price: 1 });
    },
    async list(q: Query) {
      const filter: Filter<Document> = {
        name: { $regex: q.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' },
        price: { $gte: q.min, $lte: q.max },
      };
      if (q.category) filter.category = q.category;
      const [items, total] = await Promise.all([
        collection
          .find(filter)
          .sort({ [q.sort]: q.direction === 'asc' ? 1 : -1, _id: 1 })
          .skip((q.page - 1) * q.limit)
          .limit(q.limit)
          .toArray(),
        collection.countDocuments(filter),
      ]);
      return { items, total, page: q.page };
    },
    async get(id) {
      return collection.findOne({ _id: id });
    },
    async create(p) {
      const doc = { _id: randomUUID(), ...p };
      await collection.insertOne(doc);
      return doc;
    },
    async bulk(items) {
      const docs = items.map((p) => ({ _id: randomUUID(), ...p }));
      await client.withSession((session) =>
        session.withTransaction(async () => {
          await collection.insertMany(docs, { session });
        }),
      );
      return docs;
    },
    async replace(id, p) {
      return collection.findOneAndReplace({ _id: id }, p, { returnDocument: 'after' });
    },
    async patch(id, p) {
      return collection.findOneAndUpdate({ _id: id }, { $set: p }, { returnDocument: 'after' });
    },
    async remove(id) {
      return (await collection.deleteOne({ _id: id })).deletedCount > 0;
    },
    async aggregate() {
      return collection
        .aggregate([
          {
            $group: {
              _id: '$category',
              count: { $sum: 1 },
              average: { $avg: '$price' },
              inventory: { $sum: '$stock' },
              minimum: { $min: '$price' },
              maximum: { $max: '$price' },
            },
          },
          { $sort: { inventory: -1 } },
          {
            $project: {
              _id: 0,
              category: '$_id',
              count: 1,
              average: 1,
              inventory: 1,
              minimum: 1,
              maximum: 1,
            },
          },
        ])
        .toArray();
    },
    async transfer(from, to, quantity) {
      return client.withSession((session) =>
        session.withTransaction(async () => {
          const debit = await collection.findOneAndUpdate(
            { _id: from, stock: { $gte: quantity } },
            { $inc: { stock: -quantity } },
            { session, returnDocument: 'after' },
          );
          if (!debit) throw new HttpError(409, 'Source missing or insufficient stock');
          const credit = await collection.findOneAndUpdate(
            { _id: to },
            { $inc: { stock: quantity } },
            { session, returnDocument: 'after' },
          );
          if (!credit) throw new HttpError(404, 'Destination missing');
          return { from: debit, to: credit };
        }),
      );
    },
  };
}
