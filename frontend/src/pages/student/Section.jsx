import React from 'react';
import { PageHead } from '../../ui/kit.jsx';
import StudentReport from '../../ui/StudentReport.jsx';

const TITLES = {
  attendance: ['Attendance', 'Monthly attendance with absent dates, by subject.'],
  tests: ['Test reports', 'Marks, feedback and month-on-month progress. Scores below 50% are shown in red.'],
  assignments: ['Assignments', 'This month’s assignments and whether each is completed.'],
};

export default function Section({ section }) {
  const [title, sub] = TITLES[section];
  return (
    <>
      <PageHead title={title} subtitle={sub} />
      <StudentReport key={section} endpoint="/me/report" section={section} />
    </>
  );
}
