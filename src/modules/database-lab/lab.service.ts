import { postgresRepository } from '../../database/postgres.ts';
import { mysqlRepository } from '../../database/mysql.ts';
import { mongoRepository } from '../../database/mongodb.ts';
import { HttpError } from '../../utils/http.ts';
import type { Repository } from './lab.schemas.ts';

const factories = {
  postgres: { url: process.env.POSTGRES_URL, create: postgresRepository },
  mysql: { url: process.env.MYSQL_URL, create: mysqlRepository },
  mongodb: { url: process.env.MONGO_URL, create: mongoRepository },
};
const connections = new Map<string, Promise<Repository>>();
export async function repository(name: string): Promise<Repository> {
  if (!Object.hasOwn(factories, name)) throw new HttpError(404, 'Unknown database');
  const factory = factories[name as keyof typeof factories];
  if (!factory.url) throw new HttpError(503, 'Configure the database connection URL in .env');
  let connection = connections.get(name);
  if (!connection) {
    const db = factory.create(factory.url);
    connection = db
      .init()
      .then(() => db)
      .catch((error) => {
        connections.delete(name);
        console.error('Database initialization failed:', name, error.message);
        throw new HttpError(503, 'Database connection or initialization failed');
      });
    connections.set(name, connection);
  }
  return connection;
}
