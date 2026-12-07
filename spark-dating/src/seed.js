// Fills the database with demo people so the site isn't empty on first run.
// Usage: npm run seed    (safe to run more than once)
import { pathToFileURL } from 'node:url';
import { openDb, transaction } from './db.js';
import { hashPassword } from './auth.js';
import { validateProfile, latestBirthdateForAge } from './validate.js';

export const DEMO_EMAIL = 'demo@spark.test';
export const DEMO_PASSWORD = 'sparkdemo123';

const DEMO_USER = {
  name: 'Demo',
  age: 27,
  gender: 'woman',
  interested_in: ['man', 'woman', 'nonbinary'],
  city: 'London',
  bio: 'This is the demo account. Some people here have already liked you — like them back to get a match!',
};

// likesDemo: this person has already liked the demo account, so liking them back makes a match.
const PEOPLE = [
  { name: 'Alex', age: 29, gender: 'man', interested_in: ['woman'], city: 'London', likesDemo: true,
    bio: 'Coffee snob, weekend hiker and terrible at pub quizzes. Looking for someone to explore new places with.' },
  { name: 'Sam', age: 26, gender: 'nonbinary', interested_in: ['man', 'woman', 'nonbinary'], city: 'Manchester', likesDemo: true,
    bio: 'Illustrator. I will draw you a tiny portrait on a napkin on our first date.' },
  { name: 'Priya', age: 27, gender: 'woman', interested_in: ['man', 'woman'], city: 'Leeds', likesDemo: true,
    bio: 'Climber, bookworm, makes a mean dal. Tell me the last book you could not put down.' },
  { name: 'Leo', age: 28, gender: 'man', interested_in: ['woman'], city: 'Glasgow', likesDemo: true,
    bio: 'Musician by night, software tester by day. Will absolutely find the bugs in your playlist.' },
  { name: 'Jordan', age: 31, gender: 'man', interested_in: ['woman', 'man'], city: 'Bristol',
    bio: 'Cyclist and amateur baker. Sourdough starter is called Doughvid Bowie.' },
  { name: 'Maya', age: 24, gender: 'woman', interested_in: ['woman', 'nonbinary'], city: 'Edinburgh',
    bio: 'Marine biology student. Ask me about octopuses, I dare you.' },
  { name: 'Tom', age: 33, gender: 'man', interested_in: ['woman'], city: 'Brighton',
    bio: 'Sea swimmer all year round. Yes, even in January.' },
  { name: 'Ellie', age: 25, gender: 'woman', interested_in: ['man', 'woman'], city: 'Liverpool',
    bio: 'Nurse, dog mum, karaoke enthusiast. My go-to song is a secret until the second date.' },
  { name: 'Noah', age: 32, gender: 'man', interested_in: ['woman', 'nonbinary'], city: 'Oxford',
    bio: 'History teacher who still gets excited about castles.' },
  { name: 'Zoe', age: 29, gender: 'nonbinary', interested_in: ['woman', 'nonbinary'], city: 'Cambridge',
    bio: 'Plant parent to 41 plants. Looking for someone who can water them when I travel.' },
  { name: 'Chloe', age: 30, gender: 'woman', interested_in: ['man'], city: 'Cardiff',
    bio: 'Rugby fan and food truck owner. Come for the tacos, stay for the chat.' },
  { name: 'Ravi', age: 35, gender: 'man', interested_in: ['woman'], city: 'Birmingham',
    bio: 'Architect. I have strong opinions about staircases.' },
];

function birthdateForAge(age) {
  // 40 days before the latest birthdate for this age, so they are exactly `age` today.
  const latest = new Date(`${latestBirthdateForAge(age)}T00:00:00Z`);
  latest.setUTCDate(latest.getUTCDate() - 40);
  return latest.toISOString().slice(0, 10);
}

function slug(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export function seed(db) {
  const passwordHash = hashPassword(DEMO_PASSWORD);
  const insert = db.prepare(
    `INSERT OR IGNORE INTO users (email, password_hash, name, birthdate, gender, interested_in, city, bio)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const idOf = (email) => db.prepare('SELECT id FROM users WHERE email = ?').get(email).id;

  return transaction(db, () => {
    const add = (email, person) => {
      const p = validateProfile({ ...person, birthdate: birthdateForAge(person.age) });
      insert.run(email, passwordHash, p.name, p.birthdate, p.gender, p.interested_in, p.city, p.bio);
      return idOf(email);
    };
    const demoId = add(DEMO_EMAIL, DEMO_USER);
    let created = 0;
    for (const person of PEOPLE) {
      const id = add(`${slug(person.name)}@spark.test`, person);
      created += 1;
      if (person.likesDemo) {
        db.prepare('INSERT OR IGNORE INTO swipes (user_id, target_id, liked) VALUES (?, ?, 1)').run(id, demoId);
      }
    }
    return { demoId, people: created };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = openDb(process.env.DB_PATH || 'data/spark.db');
  const { people } = seed(db);
  db.close();
  console.log(`Seeded ${people} demo people.`);
  console.log(`Log in with ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
}
