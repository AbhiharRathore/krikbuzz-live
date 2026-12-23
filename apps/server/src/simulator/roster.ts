export interface Team {
  name: string;
  /** For the scoreboard, where the full name does not fit. */
  shortName: string;
  color: string;
  /** 11 players in batting order. */
  players: string[];
}

export type Side = 'a' | 'b';

// Every player is made up, and no name appears twice.
export const TEAMS: Record<Side, Team> = {
  a: {
    name: 'Konkan Comets',
    shortName: 'Comets',
    color: '#e2452b',
    players: [
      'R. Kale',
      'A. Desai',
      'V. Sawant',
      'N. Gokhale',
      'P. Bhosle',
      'K. Wagle',
      'D. Mhatre',
      'T. Rane',
      'S. Phadke',
      'M. Kelkar',
      'J. Dabholkar',
    ],
  },
  b: {
    name: 'Malwa Meteors',
    shortName: 'Meteors',
    color: '#1f55e0',
    players: [
      'G. Rajput',
      'F. Qureshi',
      'U. Bundela',
      'I. Malviya',
      'O. Parmar',
      'C. Dhakad',
      'E. Bairagi',
      'W. Sisodia',
      'Z. Khatri',
      'H. Nagar',
      'Q. Ansari',
    ],
  },
};

/** The last 6 in the order bowl; number 5 keeps wicket. */
export const bowlersOf = (team: Team): string[] => team.players.slice(5);
export const keeperOf = (team: Team): string => team.players[4]!;
