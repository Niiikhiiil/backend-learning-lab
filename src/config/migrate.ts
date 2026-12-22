import { migrate } from '../database/migrations.ts';
migrate();
console.log('Database migrations applied');
