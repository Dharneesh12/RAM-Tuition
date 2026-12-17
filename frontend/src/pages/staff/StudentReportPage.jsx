import React from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { Async, PageHead, Avatar, Badge } from '../../ui/kit.jsx';
import StudentReport from '../../ui/StudentReport.jsx';
import { classLabel } from '../../lib/format.js';

export default function StudentReportPage() {
  const { id } = useParams();
  const q = useApi(`/students/${id}`);
  return (
    <Async q={q}>
      {(s) => (
        <>
          <PageHead back={<Link to="/students" className="small row" style={{ gap: 4, marginBottom: 6 }}><ArrowLeft size={15} />Student reports</Link>}
            title={<span className="row"><Avatar name={s.name} />{s.name}</span>}
            subtitle={`${s.code} · ${classLabel(s.grade, s.board)}`}
            actions={<div className="chips">{s.subjects.map((x) => <Badge key={x.subjectId} tone="brand">{x.subject}</Badge>)}</div>} />
          <StudentReport endpoint={`/reports/student/${id}`} sectionTabs />
        </>
      )}
    </Async>
  );
}
