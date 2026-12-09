import React from 'react';

interface PageHeaderProps {
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  actions,
}) => {
  return (
    <header className="vd-page-header">
      <div style={{ minWidth: 0 }}>
        <h2 className="vd-page-title">{title}</h2>
        <p className="vd-page-subtitle">{subtitle}</p>
      </div>
      {actions && <div className="vd-page-actions">{actions}</div>}
    </header>
  );
};
