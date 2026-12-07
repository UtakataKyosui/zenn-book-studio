import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface Field {
  name: string;
  label: string;
  placeholder?: string;
  optional?: boolean;
  /** Shows a file picker for these types, such as "image/*", instead of a text box. */
  accept?: string;
}
interface AskOptions {
  title: string;
  description?: string;
  fields: Field[];
  submit?: string;
}
interface ConfirmOptions {
  title: string;
  description?: string;
  action?: string;
  /** Styles the action as irreversible, such as deleting a chapter. */
  destructive?: boolean;
}
type Values = Record<string, string>;
export interface Answer {
  values: Values;
  /** The file chosen in each file field; a field with nothing chosen is absent. */
  files: Record<string, File>;
}

interface Dialogs {
  /** Resolves with the entered values, or null when cancelled. */
  ask(options: AskOptions): Promise<Values | null>;
  /** Like `ask`, and also hands back the files chosen in fields that have `accept`. */
  askWithFiles(options: AskOptions): Promise<Answer | null>;
  confirm(options: ConfirmOptions): Promise<boolean>;
}

const DialogContext = createContext<Dialogs | null>(null);

export function useDialogs() {
  const dialogs = useContext(DialogContext);
  if (!dialogs) throw Error("DialogProvider is missing");
  return dialogs;
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [form, setForm] = useState<AskOptions | null>(null);
  const [question, setQuestion] = useState<ConfirmOptions | null>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const resolveForm = useRef<(answer: Answer | null) => void>(() => {});
  const resolveQuestion = useRef<(answer: boolean) => void>(() => {});

  const askWithFiles = useCallback(
    (options: AskOptions) =>
      new Promise<Answer | null>((resolve) => {
        resolveForm.current = resolve;
        setForm(options);
      }),
    [],
  );
  const ask = useCallback(
    async (options: AskOptions) => (await askWithFiles(options))?.values ?? null,
    [askWithFiles],
  );
  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        resolveQuestion.current = resolve;
        setQuestion(options);
      }),
    [],
  );

  function closeForm(answer: Answer | null) {
    setForm(null);
    resolveForm.current(answer);
    resolveForm.current = () => {};
  }
  function answer(value: boolean) {
    setQuestion(null);
    resolveQuestion.current(value);
    resolveQuestion.current = () => {};
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const files: Record<string, File> = {};
    const values = Object.fromEntries(
      form!.fields.map((field) => {
        const value = data.get(field.name);
        if (value instanceof File) {
          if (value.size > 0) files[field.name] = value;
          return [field.name, value.name];
        }
        return [field.name, typeof value === "string" ? value : ""];
      }),
    );
    closeForm({ values, files });
  }

  return (
    <DialogContext.Provider value={{ ask, askWithFiles, confirm }}>
      {children}
      <Dialog
        open={!!form}
        onOpenChange={(open) => {
          if (!open) closeForm(null);
        }}
      >
        <DialogContent initialFocus={firstField}>
          {form && (
            <form onSubmit={submit} className="grid gap-4">
              <DialogHeader>
                <DialogTitle>{form.title}</DialogTitle>
                {form.description && <DialogDescription>{form.description}</DialogDescription>}
              </DialogHeader>
              {form.fields.map((field, index) => (
                <div key={field.name} className="grid gap-2">
                  <Label htmlFor={"field-" + field.name}>{field.label}</Label>
                  <Input
                    id={"field-" + field.name}
                    name={field.name}
                    type={field.accept ? "file" : undefined}
                    accept={field.accept}
                    placeholder={field.placeholder}
                    required={!field.optional}
                    ref={index === 0 ? firstField : undefined}
                    autoComplete="off"
                  />
                </div>
              ))}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => closeForm(null)}>
                  キャンセル
                </Button>
                <Button type="submit">{form.submit ?? "OK"}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={!!question}
        onOpenChange={(open) => {
          if (!open) answer(false);
        }}
      >
        <AlertDialogContent initialFocus={cancelButton}>
          <AlertDialogHeader>
            <AlertDialogTitle>{question?.title}</AlertDialogTitle>
            {question?.description && (
              <AlertDialogDescription>{question.description}</AlertDialogDescription>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel ref={cancelButton}>キャンセル</AlertDialogCancel>
            <AlertDialogAction
              variant={question?.destructive ? "destructive" : "default"}
              onClick={() => answer(true)}
            >
              {question?.action ?? "OK"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DialogContext.Provider>
  );
}
