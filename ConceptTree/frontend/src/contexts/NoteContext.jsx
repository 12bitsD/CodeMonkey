import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { notesApi } from "../services/api";
import { readLocalCache, writeLocalCache } from "../services/localCache";
import { useAuth } from "./AuthContext";
import { useToast } from "./ToastContext";

const NoteContext = createContext(null);
const NOTES_CACHE_KEY = "concept_tree_notes_cache";

const readNotesCache = () => {
  const parsed = readLocalCache(NOTES_CACHE_KEY, null);
  return Array.isArray(parsed?.notes) ? parsed.notes : [];
};

const writeNotesCache = (notes) =>
  writeLocalCache(NOTES_CACHE_KEY, {
    notes: Array.isArray(notes) ? notes : [],
    savedAt: Date.now(),
  });

const updateNotesState = (setAllNotes, updater) => {
  setAllNotes((prev) => {
    const next = updater(prev);
    writeNotesCache(next);
    return next;
  });
};

export const useNoteContext = () => {
  const context = useContext(NoteContext);
  if (!context) {
    throw new Error("useNoteContext must be used within a NoteProvider");
  }
  return context;
};

const createNoteActions = (setAllNotes, toast) => {
  const runAction = async (request, errorMessage, applyLocal) => {
    try {
      const result = await request();
      if (applyLocal) {
        updateNotesState(setAllNotes, (prev) => applyLocal(prev, result));
      }
      return result;
    } catch (error) {
      toast.error(errorMessage);
      throw error;
    }
  };

  return {
    setAllNotes,
    addNote: (planId, nodeId, content) =>
      runAction(
        () => notesApi.create(planId, nodeId, content),
        "添加笔记失败",
        (prev, newNote) => [newNote, ...prev],
      ),
    updateNote: (noteId, content) =>
      runAction(
        () => notesApi.update(noteId, content),
        "更新笔记失败",
        (prev, updated) =>
          prev.map((note) =>
            note.id === noteId ? { ...note, ...updated, content } : note,
          ),
      ),
    deleteNote: (noteId) =>
      runAction(
        () => notesApi.delete(noteId),
        "删除笔记失败",
        (prev) => prev.filter((note) => note.id !== noteId),
      ),
  };
};

export const NoteProvider = ({ children }) => {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const toast = useToast();

  const [allNotes, setAllNotes] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const refreshNotes = useCallback(async () => {
      if (authLoading) {
        return;
      }
      setIsLoading(true);
      try {
        if (isAuthenticated) {
          const notesList = await notesApi.list();
          const next = Array.isArray(notesList)
            ? notesList
            : notesList?.notes || [];
          updateNotesState(setAllNotes, () => next);
          setLoadError(null);
        } else {
          updateNotesState(setAllNotes, () => []);
          setLoadError(null);
        }
      } catch (error) {
        if (error?.status === 401) {
          updateNotesState(setAllNotes, () => []);
          setLoadError(null);
          return;
        }
        const cachedNotes = readNotesCache();
        setAllNotes(cachedNotes);
        setLoadError(error);
        toast.error(
          cachedNotes.length > 0
            ? "加载笔记失败，已显示本地缓存"
            : "加载笔记失败，请稍后重试",
        );
      } finally {
        setIsLoading(false);
      }
  }, [authLoading, isAuthenticated, toast]);

  useEffect(() => {
    refreshNotes();
  }, [refreshNotes]);

  const actions = useMemo(
    () => ({ ...createNoteActions(setAllNotes, toast), refreshNotes }),
    [toast, refreshNotes],
  );
  const value = useMemo(
    () => ({ allNotes, isLoading, loadError, actions }),
    [actions, allNotes, isLoading, loadError],
  );

  return (
    <NoteContext.Provider value={value}>{children}</NoteContext.Provider>
  );
};
