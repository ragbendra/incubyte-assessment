import concertImage from '../assets/images/category-concert.svg';
import conferenceImage from '../assets/images/category-conference.svg';
import sportsImage from '../assets/images/category-sports.svg';
import theatreImage from '../assets/images/category-theatre.svg';
import type { Category } from './types';

export const categoryImages: Record<Category, string> = { concert: concertImage, conference: conferenceImage, sports: sportsImage, theatre: theatreImage };
export const categoryColours: Record<Category, string> = { concert: 'bg-concert', conference: 'bg-conference', sports: 'bg-sports', theatre: 'bg-theatre' };

/** General wording per category. Events carry no description of their own. */
export const categoryDescriptions: Record<Category, string> = {
  concert: 'A live music performance. Arrive a little early to settle in before it starts.',
  conference: 'Talks and sessions with speakers and other attendees. Arrive early to find your way around.',
  sports: 'A live match day. Arrive early to get through the entrance before play begins.',
  theatre: 'A live stage performance. Arrive early so you are seated before it starts.',
};
