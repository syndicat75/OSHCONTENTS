"use client";

import * as React from "react";
import { collection, getCountFromServer, query, where } from "firebase/firestore";
import { firebase } from "@/lib/firebase/client";
import { subscribeProjects } from "./projects";
import { subscribeBrands } from "./brands";
import type { BrandProfile, Project } from "@/lib/domain/types";

interface ListState<T> {
  data: T[];
  loading: boolean;
  error: unknown;
}

export function useProjects(orgId: string | undefined): ListState<Project> {
  const [state, setState] = React.useState<ListState<Project>>({ data: [], loading: true, error: null });
  React.useEffect(() => {
    if (!orgId) return;
    return subscribeProjects(
      orgId,
      (data) => setState({ data, loading: false, error: null }),
      (error) => setState((s) => ({ ...s, loading: false, error })),
    );
  }, [orgId]);
  return state;
}

export function useBrands(orgId: string | undefined): ListState<BrandProfile> {
  const [state, setState] = React.useState<ListState<BrandProfile>>({ data: [], loading: true, error: null });
  React.useEffect(() => {
    if (!orgId) return;
    return subscribeBrands(
      orgId,
      (data) => setState({ data, loading: false, error: null }),
      (error) => setState((s) => ({ ...s, loading: false, error })),
    );
  }, [orgId]);
  return state;
}

/** 컬렉션 문서 수 (서버 집계 쿼리, 문서를 내려받지 않음) */
export function useCollectionCount(orgId: string | undefined, collectionName: string) {
  const [count, setCount] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (!orgId) return;
    let cancelled = false;
    const { db } = firebase();
    getCountFromServer(query(collection(db, collectionName), where("orgId", "==", orgId)))
      .then((r) => !cancelled && setCount(r.data().count))
      .catch(() => !cancelled && setCount(null));
    return () => {
      cancelled = true;
    };
  }, [orgId, collectionName]);
  return count;
}
