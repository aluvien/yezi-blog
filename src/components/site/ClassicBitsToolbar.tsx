"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { MomentFilter } from "@/lib/moment-feed";

const MomentForm = dynamic(() => import("@/components/admin/MomentForm"), { ssr: false });

export function ClassicBitsToolbar({ years, count, isAuthorized, filter, onFilter }: {
  years: string[];
  count: number;
  isAuthorized: boolean;
  filter: MomentFilter;
  onFilter: (filter: MomentFilter) => void;
}) {
  const { query, year: activeYear } = filter;
  const [open, setOpen] = useState(false);
  const chooseYear = (year: string) => onFilter({ query, year });

  return (
    <>
      <div className="bits-toolbar">
        <div className="bits-controls">
          <div className="bits-year-filter" role="group" aria-label="按年份筛选絮语">
            <span className="bits-year-filter__cursor" aria-hidden="true" />
            <button className={`bits-year-filter__item bits-year-filter__item--all ${activeYear === "" ? "is-active" : ""}`} type="button" onClick={() => chooseYear("")}>全部</button>
            {years.map((year) => <button className={`bits-year-filter__item ${activeYear === year ? "is-active" : ""}`} type="button" key={year} onClick={() => chooseYear(year)}>{year}</button>)}
          </div>
          <div className="bits-controls__actions">
            <div className="bits-controls__search-cluster">
              <form className="bits-search" role="search" onSubmit={event => event.preventDefault()}>
                <label className="sr-only" htmlFor="classic-bits-search">搜索絮语</label>
                <input id="classic-bits-search" value={query} onChange={event => onFilter({ query: event.target.value, year: activeYear })} type="search" placeholder="搜索：关键词 / 标签" autoComplete="off" enterKeyHint="search" />
                <div className="bits-year-select-wrap" data-empty={activeYear ? "false" : "true"} data-active={activeYear ? "true" : "false"}>
                  <label className="sr-only" htmlFor="classic-bits-year">按年份筛选絮语</label>
                  <select id="classic-bits-year" className="bits-year-select" value={activeYear} onChange={(event) => chooseYear(event.target.value)} aria-label="按年份筛选絮语">
                    <option value="">全部</option>
                    {years.map((year) => <option value={year} key={year}>{year}</option>)}
                  </select>
                </div>
                <button className="bits-search-btn" type="submit">搜索</button>
              </form>
            </div>
            {isAuthorized ? <button className="new" type="button" aria-label="碎碎念" onClick={() => setOpen((value) => !value)}><span className="new-icon" aria-hidden="true">✍</span><span className="new-label">{open ? "收起" : "碎碎念"}</span></button> : null}
          </div>
        </div>
        <div className="bits-status" id="bits-search-status" aria-live="polite">{query.trim() || activeYear ? `显示 ${count} 条絮语` : count > 0 ? "" : "还没有絮语"}</div>
        <div className="bits-draft-load-status" id="bits-draft-load-status" />
      </div>
      {open && isAuthorized ? <div className="classic-bits-publisher"><MomentForm compact uploadEndpoint="/api/moments/upload" onSuccess={() => setOpen(false)} onCancel={() => setOpen(false)} /></div> : null}
    </>
  );
}
