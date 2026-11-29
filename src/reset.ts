import { store } from './services/store';

store.reset();
console.log('FBFS claims store reset to seed data', store.stats());
