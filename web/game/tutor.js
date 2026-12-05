// Tutorial texts, per lesson and per kind of next move (touch / mouse wording).

export const TUTOR = {
  'tutorials/drag.level.json': {
    place: { touch: 'Drag the plank into the hole in the floor.', mouse: 'Drag the plank into the hole in the floor.' },
  },
  'tutorials/turn.level.json': {
    turn: {
      touch: 'Touch the plank, then drag the round handle to turn it. (Two fingers work too.)',
      mouse: 'Click the plank, then drag the round handle to turn it. (Or scroll over it.)',
    },
    place: { touch: 'Now drag it into the hole.', mouse: 'Now drag it into the hole.' },
  },
  'tutorials/saw.level.json': {
    cut: { touch: 'Swipe across the plank from one dot to another to saw it.', mouse: 'Drag across the plank from one dot to another to saw it.' },
    place: { touch: 'Drag each piece into the hole. Close is enough: they snap into place.', mouse: 'Drag each piece into the hole. Close is enough: they snap into place.' },
  },
  'tutorials/tutorial.level.json': {
    cut: { touch: 'Cuts can go corner to corner too. Look at the hole: where must the saw go?', mouse: 'Cuts can go corner to corner too. Look at the hole: where must the saw go?' },
    turn: { touch: 'Turn the pieces to fit with their round handles.', mouse: 'Turn the pieces to fit: drag the round handle, scroll, or Q / E while dragging.' },
    place: { touch: 'Fit the pieces into the hole.', mouse: 'Fit the pieces into the hole.' },
    undo: { touch: 'That cut does not fit the hole. The undo-cut button takes it back.', mouse: 'That cut does not fit the hole. The undo-cut button takes it back.' },
  },
};

