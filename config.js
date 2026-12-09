import path from 'path';

export const CONFIG = {
  profile: {
    name: 'Shivam Patkar',
    title: 'Full Stack Developer | React Native',
    email: 'shivampatkar2601@gmail.com',
    phone: '+91 9302386929',
    location: 'Jabalpur, India',
    github: 'github.com/shivampatkar',
    linkedin: 'linkedin.com/in/shivam-patkar-26s01',
    experienceYears: '1+',
    currentCompany: 'Ouranos Robotics Pvt. Ltd. (KrishiVerse)',
  },
  resumes: {
    reactNative: path.resolve('./react native roles/shivam_patkar_resume.pdf'),
    fullStack: path.resolve('./full stack roles/shivam_patkar_resume.pdf'),
    tailoredDir: path.resolve('./tailored_resumes'),
  },
  // Clean, focused, natural search phrases (one by one) as per LinkedIn search indexing
  searchQueries: [
    'mern stack developer hiring fresher',
    'react native hiring fresher',
    'full stack developer hiring fresher',
    'react native developer hiring 1 year',
    'mern stack hiring 1 year',
    'full stack developer hiring 1 year',
    'react native junior hiring',
    'mern stack junior hiring'
  ],
  chromeDebugUrl: 'http://localhost:9222',
  historyFile: path.resolve('./drafted_history.json')
};
