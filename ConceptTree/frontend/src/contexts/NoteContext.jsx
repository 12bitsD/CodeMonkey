import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { notesApi } from "../services/api";
import { useAuth } from "./AuthContext";
import { useToast } from "./ToastContext";

const NoteContext = createContext(null);
const NOTES_CACHE_KEY = "concept_tree_notes_cache";

const readNotesCache = () => {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(NOTES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.notes) ? parsed.notes : [];
  } catch {
    return [];
  }
};

const writeNotesCache = (notes) => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      NOTES_CACHE_KEY,
      JSON.stringify({ notes: Array.isArray(notes) ? notes : [], savedAt: Date.now() }),
    );
  } catch {
    // localStorage may be unavailable; notes still work for this session.
  }
};

export const useNoteContext = () => {
  const context = useContext(NoteContext);
  if (!context) {
    throw new Error("useNoteContext must be used within a NoteProvider");
  }
  return context;
};

export const NoteProvider = ({ children }) => {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const toast = useToast();

  const [allNotes, setAllNotes] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const notesRef = useRef(allNotes);
  notesRef.current = allNotes;

  const refreshNotes = useCallback(async ({ silent = false } = {}) => {
    if (authLoading) return [];
    if (!silent) setIsLoading(true);
    try {
      if (isAuthenticated) {
        const notesList = await notesApi.list();
        const nextNotes = Array.isArray(notesList) ? notesList : (notesList?.notes || []);
        setAllNotes(nextNotes);
        writeNotesCache(nextNotes);
        setLoadError(null);
        return nextNotes;
      }
      setAllNotes([]);
      writeNotesCache([]);
      setLoadError(null);
      return [];
    } catch (error) {
      if (error?.status === 401) {
        setAllNotes([]);
        writeNotesCache([]);
        setLoadError(null);
        return [];
      }
      const cachedNotes = readNotesCache();
      setAllNotes(cachedNotes);
      setLoadError(error);
      if (!silent) {
        toast.error(
          cachedNotes.length > 0
            ? "加载笔记失败，已显示本地缓存"
            : "加载笔记失败，请稍后重试",
        );
      }
      return cachedNotes;
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [authLoading, isAuthenticated, toast]);

  useEffect(() => {
    refreshNotes();
  }, [refreshNotes]);

  const actions = useMemo(
    () => ({
      setAllNotes,
      refreshNotes,
      async addNote(planId, nodeId, content) {
        try {
          const newNote = await notesApi.create(planId, nodeId, content);
          setAllNotes((prev) => {
            const next = [newNote, ...prev];
            writeNotesCache(next);
            return next;
          });
          return newNote;
        } catch (error) {
          toast.error("添加笔记失败");
          throw error;
        }
      },
      async updateNote(noteId, content) {
        const previousNotes = notesRef.current;
        const optimisticNotes = previousNotes.map((note) =>
          note.id === noteId ? { ...note, content } : note,
        );
        setAllNotes(optimisticNotes);
        writeNotesCache(optimisticNotes);
        try {
          const updatedNote = await notesApi.update(noteId, content);
          setAllNotes((prev) => {
            const next = prev.map((note) =>
              note.id === noteId ? { ...note, ...updatedNote, content } : note,
            );
            writeNotesCache(next);
            return next;
          });
          return updatedNote;
        } catch (error) {
          setAllNotes(previousNotes);
          writeNotesCache(previousNotes);
          toast.error("更新笔记失败");
          throw error;
        }
      },
      async deleteNote(noteId) {
        const previousNotes = notesRef.current;
        const nextNotes = previousNotes.filter((note) => note.id !== noteId);
        setAllNotes(nextNotes);
        writeNotesCache(nextNotes);
        try {
          await notesApi.delete(noteId);
        } catch (error) {
          setAllNotes(previousNotes);
          writeNotesCache(previousNotes);
          toast.error("删除笔记失败");
          throw error;
        }
      },
    }),
    [refreshNotes, toast],
  );

  const value = useMemo(
    () => ({
      allNotes,
      isLoading,
      loadError,
      actions,
    }),
    [actions, allNotes, isLoading, loadError],
  );

  return <NoteContext.Provider value={value}>{children}</NoteContext.Provider>;
};
