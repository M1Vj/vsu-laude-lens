// Wholly synthetic BSCS academic record fixture for UI regression checks (no real student data).
const toSubject = (termId, updatedAt) => ([code, title, units, final = null], index) => {
  const pending = final === null;
  return {
    id: `${termId}-${index + 1}`,
    code,
    title,
    units,
    academic: true,
    credited: true,
    final: pending ? null : final.toFixed(2),
    completion: null,
    remark: pending ? '' : 'Passed',
    approved: !pending,
    pending,
    statusLabel: pending ? 'Pending' : 'Approved',
    updatedAt: pending ? null : updatedAt,
  };
};

const semester = (id, year, period, name, updatedAt, rows) => ({
  id,
  year,
  period,
  name,
  status: 'ok',
  subjects: rows.map(toSubject(id, updatedAt)),
});

module.exports = [
  semester('2026-1', '2026–2027', '1', 'First Semester', '2026-12-18', [
    ['CMSC 142', 'Design and Analysis of Algorithms', 3, 1.25],
    ['CMSC 141', 'Automata and Language Theory', 3, 1.50],
    ['CMSC 131', 'Computer Organization and Assembly', 3, 1.50],
    ['CMSC 150', 'Numerical and Symbolic Computation', 3, 1.25],
    ['GE 108', 'Ethics in Computing and Society', 3, 1.25],
    ['CMSC 165', 'Software Engineering Studio', 3, null],
    ['CMSC 172', 'Machine Learning Foundations', 3, null],
  ]),
  semester('2025-2', '2025–2026', '2', 'Second Semester', '2026-05-29', [
    ['CMSC 125', 'Operating Systems', 3, 1.50],
    ['CMSC 127', 'Database Management Systems', 3, 1.25],
    ['CMSC 128', 'Systems Analysis and Design', 3, 1.50],
    ['CMSC 137', 'Data Communications and Networking', 3, 1.75],
    ['STAT 101', 'Applied Statistics for Computing', 3, 1.50],
    ['GE 107', 'Science, Technology, and Society', 3, 1.25],
    ['PATHFIT 4', 'Team Sports and Recreation', 2, 1.25],
  ]),
  semester('2025-1', '2025–2026', '1', 'First Semester', '2025-12-19', [
    ['CMSC 123', 'Data Structures and Abstractions', 3, 1.50],
    ['CMSC 124', 'Programming Language Concepts', 3, 1.75],
    ['CMSC 130', 'Logic Design and Digital Circuits', 3, 1.75],
    ['MATH 121', 'Linear Algebra', 3, 1.50],
    ['CMSC 126', 'Web Application Engineering', 3, 1.25],
    ['GE 106', 'Art Appreciation', 3, 1.50],
    ['PATHFIT 3', 'Individual and Dual Sports', 2, 1.25],
  ]),
  semester('2024-2', '2024–2025', '2', 'Second Semester', '2025-05-30', [
    ['CMSC 57', 'Discrete Mathematical Structures II', 3, 1.75],
    ['CMSC 22', 'Object-Oriented Programming', 3, 1.50],
    ['MATH 102', 'Integral Calculus', 4, 1.75],
    ['PHYS 102', 'Electricity and Magnetism', 3, 2.00],
    ['GE 105', 'Readings in Philippine History', 3, 1.50],
    ['GE 104', 'Purposive Communication', 3, 1.50],
    ['PATHFIT 2', 'Exercise-Based Fitness Activities', 2, 1.25],
    ['NSTP 2', 'Civic Welfare Training Service II', 3, 1.25],
  ]),
  semester('2024-1', '2024–2025', '1', 'First Semester', '2024-12-20', [
    ['CMSC 56', 'Discrete Mathematical Structures I', 3, 1.50],
    ['CMSC 21', 'Fundamentals of Programming', 3, 1.25],
    ['MATH 101', 'Differential Calculus', 4, 1.75],
    ['PHYS 101', 'Mechanics and Thermodynamics', 3, 1.75],
    ['GE 103', 'Mathematics in the Modern World', 3, 1.50],
    ['GE 102', 'Understanding the Self', 3, 1.50],
    ['PATHFIT 1', 'Movement Competency Training', 2, 1.25],
    ['NSTP 1', 'Civic Welfare Training Service I', 3, 1.25],
  ]),
  semester('2023-2', '2023–2024', '2', 'Second Semester', '2024-05-31', [
    ['CMSC 11', 'Introduction to Computing', 3, 1.25],
    ['MATH 17', 'Algebra and Trigonometry', 4, 1.50],
    ['ENG 10', 'Technical Writing Foundations', 3, 1.50],
    ['GE 101', 'Contemporary World Perspectives', 3, 1.25],
    ['HIST 10', 'Rizal Life and Works', 3, 1.25],
    ['PE 11', 'Foundations of Physical Fitness', 2, 1.25],
  ]),
];
