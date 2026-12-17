import 'reflect-metadata';
import { DataSource, DataSourceOptions } from 'typeorm';
import { typeOrmConfig } from './typeorm.config';
import { isWebMode } from './mode';
import { validateWebDatabase } from './web-database';

if (isWebMode()) validateWebDatabase(process.env);

// Les commandes show et generate ne doivent jamais appliquer les migrations.
export default new DataSource({
  ...(typeOrmConfig as DataSourceOptions),
  migrationsRun: false,
});
