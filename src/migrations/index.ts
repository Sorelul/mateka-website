import * as migration_20261128_230729_initial from './20261128_230729_initial';
import * as migration_20261129_092425_user_roles from './20261129_092425_user_roles';

export const migrations = [
  {
    up: migration_20261128_230729_initial.up,
    down: migration_20261128_230729_initial.down,
    name: '20261128_230729_initial',
  },
  {
    up: migration_20261129_092425_user_roles.up,
    down: migration_20261129_092425_user_roles.down,
    name: '20261129_092425_user_roles'
  },
];
