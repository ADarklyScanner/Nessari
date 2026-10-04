import org.objectweb.asm.*;
import java.nio.file.*;

/** Drops the "method parameter names" notes that a new Java compiler writes and an old d8 can't read. Only used when the build sets OLD_D8=1. */
public class StripParams {
    public static void main(String[] a) throws Exception {
        for (String f : a) {
            Path p = Paths.get(f);
            ClassReader r = new ClassReader(Files.readAllBytes(p));
            ClassWriter w = new ClassWriter(0);
            r.accept(new ClassVisitor(Opcodes.ASM7, w) {
                @Override public MethodVisitor visitMethod(int acc, String n, String d, String s, String[] e) {
                    return new MethodVisitor(Opcodes.ASM7, super.visitMethod(acc, n, d, s, e)) { @Override public void visitParameter(String name, int access) { } };
                }
            }, 0);
            Files.write(p, w.toByteArray());
        }
    }
}
